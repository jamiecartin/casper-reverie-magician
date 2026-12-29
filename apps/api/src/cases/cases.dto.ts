import { Transform } from "class-transformer";
import { IsBoolean, IsEnum, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from "class-validator";
import { CaseStatus, Severity } from "../generated/prisma/enums.js";

const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);

export class CreateCaseDto {
  @IsUUID() contactId: string;

  @Transform(trim) @IsString() @MinLength(3) @MaxLength(200)
  subject: string;

  @IsOptional() @Transform(trim) @IsString() @MaxLength(10_000)
  description?: string;

  @IsOptional() @IsEnum(Severity) severity?: Severity;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsUUID() deviceId?: string;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsUUID() queueId?: string;
}

/**
 * Only fields sent are changed. For categoryId, deviceId, ownerId and queueId,
 * `null` clears the value (e.g. unassigns the case).
 */
export class UpdateCaseDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(3) @MaxLength(200) subject?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(10_000) description?: string;
  @IsOptional() @IsEnum(CaseStatus) status?: CaseStatus;
  @IsOptional() @IsEnum(Severity) severity?: Severity;
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsOptional() @IsUUID() deviceId?: string | null;
  @IsOptional() @IsUUID() ownerId?: string | null;
  @IsOptional() @IsUUID() queueId?: string | null;
}

export class AddNoteDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(10_000)
  body: string;

  /** false = visible to the customer (sent once channels exist). Default: internal. */
  @IsOptional() @IsBoolean() isInternal?: boolean;
}

export const CASE_VIEWS = ["mine", "open", "unassigned", "all"] as const;
export type CaseView = (typeof CASE_VIEWS)[number];

export class ListCasesQuery {
  @IsOptional() @IsIn(CASE_VIEWS) view?: CaseView;
  @IsOptional() @IsEnum(CaseStatus) status?: CaseStatus;
  @IsOptional() @IsEnum(Severity) severity?: Severity;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) q?: string;
  @IsOptional() @IsString() @MaxLength(6) page?: string;
}
