import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, type JwtPayload } from "../auth/auth.guard.js";
import { CurrentAgent } from "../common/current-agent.js";
import { ContactsService } from "../contacts/contacts.service.js";
import { PrismaService } from "../prisma.service.js";

const LIMIT = 10;

/** One search box: contacts by name/email/phone, cases by number or subject, devices by serial or IMEI. */
@Controller("search")
@UseGuards(AuthGuard)
export class SearchController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async search(@CurrentAgent() agent: JwtPayload, @Query("q") raw?: string) {
    const q = (raw ?? "").trim().slice(0, 200);
    if (q.length < 2) return { q, contacts: [], cases: [], devices: [] };
    const org = agent.org;

    const [contacts, cases, devices] = await Promise.all([
      this.prisma.contact.findMany({
        where: ContactsService.searchWhere(org, q),
        take: LIMIT,
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
        select: { id: true, firstName: true, lastName: true, email: true, phones: true },
      }),
      this.prisma.case.findMany({
        where: {
          organizationId: org,
          OR: [{ caseNumber: { contains: q, mode: "insensitive" } }, { subject: { contains: q, mode: "insensitive" } }],
        },
        take: LIMIT,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          caseNumber: true,
          subject: true,
          status: true,
          severity: true,
          contact: { select: { firstName: true, lastName: true } },
        },
      }),
      this.prisma.device.findMany({
        where: {
          organizationId: org,
          OR: [{ serialNumber: { contains: q, mode: "insensitive" } }, { imei: { contains: q } }],
        },
        take: LIMIT,
        select: {
          id: true,
          type: true,
          make: true,
          model: true,
          serialNumber: true,
          imei: true,
          contact: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
    ]);
    return { q, contacts, cases, devices };
  }
}
