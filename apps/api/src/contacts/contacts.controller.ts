import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, type JwtPayload } from "../auth/auth.guard.js";
import { ClientIp, CurrentAgent } from "../common/current-agent.js";
import { CreateContactDto, CreateDeviceDto, UpdateContactDto, UpdateDeviceDto } from "./contacts.dto.js";
import { ContactsService } from "./contacts.service.js";

@Controller()
@UseGuards(AuthGuard)
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @Get("contacts")
  list(@CurrentAgent() agent: JwtPayload, @Query("q") q?: string, @Query("page") page?: string) {
    return this.contacts.list(agent, q, page);
  }

  @Get("contacts/:id")
  get(@CurrentAgent() agent: JwtPayload, @Param("id", ParseUUIDPipe) id: string, @ClientIp() ip: string) {
    return this.contacts.get(agent, id, ip);
  }

  @Post("contacts")
  create(@CurrentAgent() agent: JwtPayload, @Body() dto: CreateContactDto, @ClientIp() ip: string) {
    return this.contacts.create(agent, dto, ip);
  }

  @Patch("contacts/:id")
  update(
    @CurrentAgent() agent: JwtPayload,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateContactDto,
    @ClientIp() ip: string,
  ) {
    return this.contacts.update(agent, id, dto, ip);
  }

  @Post("contacts/:id/devices")
  addDevice(@CurrentAgent() agent: JwtPayload, @Param("id", ParseUUIDPipe) id: string, @Body() dto: CreateDeviceDto) {
    return this.contacts.addDevice(agent, id, dto);
  }

  @Patch("devices/:id")
  updateDevice(@CurrentAgent() agent: JwtPayload, @Param("id", ParseUUIDPipe) id: string, @Body() dto: UpdateDeviceDto) {
    return this.contacts.updateDevice(agent, id, dto);
  }
}
