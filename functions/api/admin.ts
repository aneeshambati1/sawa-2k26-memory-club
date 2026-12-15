import { handle } from "../../api/admin.ts";

export async function onRequest(context: { request: Request }): Promise<Response> {
  return handle(context.request);
}
