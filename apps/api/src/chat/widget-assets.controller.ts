import { Controller, Get, NotFoundException, Res } from "@nestjs/common";
import type { Response } from "express";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// apps/api/dist/chat/ → apps/widget/dist/ (same layout locally and in the Docker image).
const WIDGET_DIR = process.env.WIDGET_DIST ?? fileURLToPath(new URL("../../../widget/dist/", import.meta.url));

/**
 * Serves the widget script (GET /widget.js) for any site to embed, and a demo page
 * (GET /widget/demo) when WIDGET_DEMO=true.
 */
@Controller()
export class WidgetAssetsController {
  @Get("widget.js")
  script(@Res() res: Response) {
    const file = `${WIDGET_DIR}widget.js`;
    if (!existsSync(file)) throw new NotFoundException("Widget not built. Run: npm run build -w @crm/widget");
    res.set({
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    res.sendFile(file);
  }

  @Get("widget/demo")
  demo(@Res() res: Response) {
    if (process.env.WIDGET_DEMO !== "true") throw new NotFoundException();
    const file = `${WIDGET_DIR}demo.html`;
    if (!existsSync(file)) throw new NotFoundException("Widget not built");
    res.set("Content-Type", "text/html; charset=utf-8");
    res.sendFile(file);
  }
}
