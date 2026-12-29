import { Global, Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AuthController } from "./auth.controller.js";
import { AuthGuard } from "./auth.guard.js";
import { AuthService } from "./auth.service.js";
import { LoginRateLimiter } from "./rate-limiter.js";
import { TokenService } from "./tokens.js";

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      global: true,
      // Lifetimes and audiences are set per token kind in TokenService.
      useFactory: () => ({ secret: process.env.JWT_SECRET }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, LoginRateLimiter, TokenService],
  exports: [AuthGuard, TokenService],
})
export class AuthModule {}
