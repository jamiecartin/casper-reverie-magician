import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditService } from "../audit.service.js";
import type { JwtPayload } from "../auth/auth.guard.js";
import { paging } from "../common/current-agent.js";
import { isUniqueViolation } from "../common/prisma-errors.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma.service.js";
import type { CreateContactDto, CreateDeviceDto, UpdateContactDto, UpdateDeviceDto } from "./contacts.dto.js";

const OPEN_STATUSES = ["NEW", "ASSIGNED", "IN_PROGRESS", "WAITING_ON_CUSTOMER", "REOPENED"] as const;

/** Contacts and their devices. Every query is scoped to the signed-in agent's organization. */
@Injectable()
export class ContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Matches name, primary or extra email, or an exact phone number. */
  static searchWhere(organizationId: string, q: string): Prisma.ContactWhereInput {
    const words = q.trim().split(/\s+/).filter(Boolean).slice(0, 4);
    const lower = q.trim().toLowerCase();
    return {
      organizationId,
      OR: [
        { email: { contains: lower, mode: "insensitive" } },
        { emails: { has: lower } },
        { phones: { has: q.trim() } },
        // Every word must match the first or last name, so "maria lo" finds Maria Lopez.
        {
          AND: words.map((w) => ({
            OR: [
              { firstName: { contains: w, mode: "insensitive" } },
              { lastName: { contains: w, mode: "insensitive" } },
            ],
          })),
        },
      ],
    };
  }

  async list(agent: JwtPayload, q?: string, page?: string) {
    const p = paging(page);
    const where = q?.trim() ? ContactsService.searchWhere(agent.org, q) : { organizationId: agent.org };
    const [items, total] = await Promise.all([
      this.prisma.contact.findMany({
        where,
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
        skip: p.skip,
        take: p.take,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          phones: true,
          tags: true,
          account: { select: { name: true } },
          _count: { select: { cases: { where: { status: { in: [...OPEN_STATUSES] } } } } },
        },
      }),
      this.prisma.contact.count({ where }),
    ]);
    return {
      items: items.map(({ _count, ...c }) => ({ ...c, openCases: _count.cases })),
      page: p.page,
      pageSize: p.size,
      total,
    };
  }

  /** The Contact 360 view: profile, devices, every case and conversation, recent activity. */
  async get(agent: JwtPayload, id: string, ip: string) {
    const contact = await this.prisma.contact.findFirst({
      where: { id, organizationId: agent.org },
      include: {
        account: { select: { id: true, name: true, type: true, tier: true } },
        devices: { orderBy: { lastSeen: "desc" } },
        cases: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            caseNumber: true,
            subject: true,
            status: true,
            severity: true,
            createdAt: true,
            resolvedAt: true,
            dueAt: true,
            owner: { select: { id: true, name: true } },
            category: { select: { name: true } },
            device: { select: { id: true, make: true, model: true } },
          },
        },
        conversations: {
          orderBy: { startedAt: "desc" },
          select: {
            id: true,
            status: true,
            channel: true,
            startedAt: true,
            endedAt: true,
            case: { select: { id: true, caseNumber: true } },
            _count: { select: { messages: true } },
          },
        },
      },
    });
    if (!contact) throw new NotFoundException("Contact not found");

    const activity = await this.prisma.caseActivity.findMany({
      where: { organizationId: agent.org, case: { contactId: id } },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: {
        id: true,
        type: true,
        body: true,
        data: true,
        isInternal: true,
        createdAt: true,
        actor: { select: { name: true } },
        case: { select: { id: true, caseNumber: true } },
      },
    });

    // Every read of a customer profile is audited (personal data).
    await this.audit.record({
      organizationId: agent.org,
      actorId: agent.sub,
      action: "contact.view",
      entityType: "contact",
      entityId: id,
      ip,
    });

    const dates = [...contact.conversations.map((c) => c.startedAt), ...contact.cases.map((c) => c.createdAt)];
    return {
      ...contact,
      activity,
      stats: {
        openCases: contact.cases.filter((c) => (OPEN_STATUSES as readonly string[]).includes(c.status)).length,
        totalCases: contact.cases.length,
        lastContactAt: dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null,
      },
    };
  }

  async create(agent: JwtPayload, dto: CreateContactDto, ip: string) {
    if (dto.accountId) await this.assertAccount(agent.org, dto.accountId);
    try {
      const contact = await this.prisma.contact.create({
        data: { ...dto, emails: dto.emails ?? [], phones: dto.phones ?? [], tags: dto.tags ?? [], organizationId: agent.org },
      });
      await this.audit.record({
        organizationId: agent.org,
        actorId: agent.sub,
        action: "contact.create",
        entityType: "contact",
        entityId: contact.id,
        ip,
      });
      return contact;
    } catch (err) {
      if (isUniqueViolation(err)) await this.throwDuplicate(agent.org, dto.email);
      throw err;
    }
  }

  async update(agent: JwtPayload, id: string, dto: UpdateContactDto, ip: string) {
    await this.assertContact(agent.org, id);
    try {
      const contact = await this.prisma.contact.update({ where: { id }, data: dto });
      await this.audit.record({
        organizationId: agent.org,
        actorId: agent.sub,
        action: "contact.update",
        entityType: "contact",
        entityId: id,
        metadata: { fields: Object.keys(dto) },
        ip,
      });
      return contact;
    } catch (err) {
      if (isUniqueViolation(err) && dto.email) await this.throwDuplicate(agent.org, dto.email);
      throw err;
    }
  }

  async addDevice(agent: JwtPayload, contactId: string, dto: CreateDeviceDto) {
    await this.assertContact(agent.org, contactId);
    if (!Object.values(dto).some((v) => v !== undefined && v !== "")) {
      throw new BadRequestException("Enter at least one device detail");
    }
    return this.prisma.device.create({
      data: { ...dto, contactId, organizationId: agent.org, source: "AGENT" },
    });
  }

  async updateDevice(agent: JwtPayload, id: string, dto: UpdateDeviceDto) {
    const device = await this.prisma.device.findFirst({ where: { id, organizationId: agent.org }, select: { id: true } });
    if (!device) throw new NotFoundException("Device not found");
    return this.prisma.device.update({ where: { id }, data: dto });
  }

  private async assertContact(organizationId: string, id: string) {
    const found = await this.prisma.contact.findFirst({ where: { id, organizationId }, select: { id: true } });
    if (!found) throw new NotFoundException("Contact not found");
  }

  private async assertAccount(organizationId: string, id: string) {
    const found = await this.prisma.account.findFirst({ where: { id, organizationId }, select: { id: true } });
    if (!found) throw new BadRequestException("Account not found");
  }

  private async throwDuplicate(organizationId: string, email: string): Promise<never> {
    const existing = await this.prisma.contact.findFirst({
      where: { organizationId, email: email.toLowerCase() },
      select: { id: true },
    });
    throw new ConflictException({
      statusCode: 409,
      message: "A contact with this email already exists",
      existingId: existing?.id,
    });
  }
}
