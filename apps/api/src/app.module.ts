import { Global, Module } from "@nestjs/common";
import { AiAgentService } from "./ai/ai-agent.service.js";
import { AuditService } from "./audit.service.js";
import { AuthModule } from "./auth/auth.module.js";
import { CasesController } from "./cases/cases.controller.js";
import { CasesService } from "./cases/cases.service.js";
import { ChatService } from "./chat/chat.service.js";
import { ConversationsController } from "./chat/conversations.controller.js";
import { CustomerService } from "./chat/customer.service.js";
import { RealtimeService } from "./chat/realtime.service.js";
import { WidgetAssetsController } from "./chat/widget-assets.controller.js";
import { WidgetController } from "./chat/widget.controller.js";
import { ContactsController } from "./contacts/contacts.controller.js";
import { ContactsService } from "./contacts/contacts.service.js";
import { HealthController } from "./health.controller.js";
import { MailService } from "./mail/mail.service.js";
import { NotificationsService } from "./notifications/notifications.service.js";
import { PrismaService } from "./prisma.service.js";
import { PresenceService } from "./routing/presence.service.js";
import { RoutingService } from "./routing/routing.service.js";
import { SlaService } from "./routing/sla.service.js";
import { TeamController } from "./routing/team.controller.js";
import { SearchController } from "./search/search.controller.js";

@Global()
@Module({
  imports: [AuthModule],
  controllers: [
    HealthController,
    ContactsController,
    CasesController,
    SearchController,
    ConversationsController,
    WidgetController,
    WidgetAssetsController,
    TeamController,
  ],
  providers: [
    PrismaService,
    AuditService,
    ContactsService,
    CasesService,
    RealtimeService,
    ChatService,
    CustomerService,
    MailService,
    NotificationsService,
    RoutingService,
    SlaService,
    PresenceService,
    AiAgentService,
  ],
  exports: [PrismaService, AuditService],
})
export class AppModule {}
