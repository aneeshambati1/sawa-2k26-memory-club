import { handle } from "../../api/staff-wall.ts";

export async function onRequest(context: { request: Request }): Promise<Response> {
  return handle(context.request);
}
