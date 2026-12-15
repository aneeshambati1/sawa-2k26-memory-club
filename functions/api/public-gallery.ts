import { handle } from "../../api/public-gallery.ts";

export async function onRequest(context: { request: Request }): Promise<Response> {
  return handle(context.request);
}
