import { handle } from "../../api/admin";

export async function onRequest(context: { request: Request }): Promise<Response> {
  return handle(context.request);
}
