import { Transform, Type } from "class-transformer";
import { IsEmail, IsEnum, IsOptional, IsString, IsUrl, IsUUID, MaxLength, MinLength, ValidateNested } from "class-validator";
import { DeviceType } from "../generated/prisma/enums.js";
import { MAX_MESSAGE } from "./chat.service.js";

const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);
const trimLower = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim().toLowerCase() : value);

/** Browser details the widget sends only when the customer ticks the consent box. */
export class CapturedDeviceDto {
  @IsOptional() @IsEnum(DeviceType) type?: DeviceType;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(40) osName?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(40) osVersion?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) browser?: string;
}

/** An anonymous visitor starting a chat. Email is required. */
export class StartChatDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(100)
  name: string;

  @Transform(trimLower) @IsEmail() @MaxLength(254)
  email: string;

  @Transform(trim) @IsString() @MinLength(1) @MaxLength(MAX_MESSAGE)
  message: string;

  @IsOptional() @ValidateNested() @Type(() => CapturedDeviceDto)
  device?: CapturedDeviceDto;
}

/** A signed-in customer starting a chat about an issue, optionally on one of their devices. */
export class CustomerStartChatDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(MAX_MESSAGE)
  message: string;

  @IsOptional() @IsUUID() deviceId?: string;

  @IsOptional() @ValidateNested() @Type(() => CapturedDeviceDto)
  device?: CapturedDeviceDto;
}

export class RequestLoginDto {
  @Transform(trimLower) @IsEmail() @MaxLength(254)
  email: string;

  /** The page to come back to; the sign-in link is this URL plus ?crm_login=… */
  @IsUrl({ require_tld: false, protocols: ["http", "https"], require_protocol: true }) @MaxLength(2000)
  returnUrl: string;
}

export class VerifyLoginDto {
  @IsString() @MinLength(20) @MaxLength(200)
  token: string;
}

export class CustomerDeviceDto {
  @IsEnum(DeviceType) type: DeviceType;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) make?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) model?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) osName?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(40) osVersion?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) serialNumber?: string;
}

export class SendMessageDto {
  @IsString() @MinLength(1) @MaxLength(MAX_MESSAGE)
  body: string;
}
