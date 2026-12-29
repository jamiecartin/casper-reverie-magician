import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from "class-validator";
import { DeviceType } from "../generated/prisma/enums.js";

const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);
const trimLower = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim().toLowerCase() : value);
const trimList = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? value.map((v) => (typeof v === "string" ? v.trim() : v)).filter((v) => v !== "") : value;

export class CreateContactDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(100)
  firstName: string;

  @Transform(trim) @IsString() @MinLength(1) @MaxLength(100)
  lastName: string;

  @Transform(trimLower) @IsEmail() @MaxLength(254)
  email: string;

  @IsOptional() @Transform(trimList) @IsArray() @ArrayMaxSize(10) @IsEmail({}, { each: true })
  emails?: string[];

  @IsOptional() @Transform(trimList) @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(40, { each: true })
  phones?: string[];

  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) addressLine1?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) addressLine2?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) city?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) region?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(20) postalCode?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(2) country?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(20) preferredChannel?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) timezone?: string;

  @IsOptional() @Transform(trimList) @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true })
  tags?: string[];

  @IsOptional() @IsUUID() accountId?: string;
}

/** Every field optional; only the fields sent are changed. */
export class UpdateContactDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) firstName?: string;
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) lastName?: string;
  @IsOptional() @Transform(trimLower) @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @Transform(trimList) @IsArray() @ArrayMaxSize(10) @IsEmail({}, { each: true }) emails?: string[];
  @IsOptional() @Transform(trimList) @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(40, { each: true }) phones?: string[];
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) addressLine1?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) addressLine2?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) city?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) region?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(20) postalCode?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(2) country?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(20) preferredChannel?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) timezone?: string;
  @IsOptional() @Transform(trimList) @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true }) tags?: string[];
}

export class CreateDeviceDto {
  @IsOptional() @IsEnum(DeviceType) type?: DeviceType;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) make?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) model?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) osName?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(40) osVersion?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) browser?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) serialNumber?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(20) imei?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(40) appVersion?: string;
}

export class UpdateDeviceDto extends CreateDeviceDto {}
