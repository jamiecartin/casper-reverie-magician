import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, type JwtPayload } from "../auth/auth.guard.js";
import { ClientIp, CurrentAgent } from "../common/current-agent.js";
import { AddNoteDto, CreateCaseDto, ListCasesQuery, UpdateCaseDto } from "./cases.dto.js";
import { CasesService } from "./cases.service.js";

@Controller()
@UseGuards(AuthGuard)
export class CasesController {
  constructor(private readonly cases: CasesService) {}

  @Get("cases")
  list(@CurrentAgent() agent: JwtPayload, @Query() query: ListCasesQuery) {
    return this.cases.list(agent, query);
  }

  @Get("cases/:id")
  get(@CurrentAgent() agent: JwtPayload, @Param("id", ParseUUIDPipe) id: string, @ClientIp() ip: string) {
    return this.cases.get(agent, id, ip);
  }

  @Post("cases")
  create(@CurrentAgent() agent: JwtPayload, @Body() dto: CreateCaseDto, @ClientIp() ip: string) {
    return this.cases.create(agent, dto, ip);
  }

  @Patch("cases/:id")
  update(
    @CurrentAgent() agent: JwtPayload,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateCaseDto,
    @ClientIp() ip: string,
  ) {
    return this.cases.update(agent, id, dto, ip);
  }

  @Post("cases/:id/notes")
  addNote(@CurrentAgent() agent: JwtPayload, @Param("id", ParseUUIDPipe) id: string, @Body() dto: AddNoteDto) {
    return this.cases.addNote(agent, id, dto);
  }

  @Get("lookups")
  lookups(@CurrentAgent() agent: JwtPayload) {
    return this.cases.lookups(agent);
  }
}
