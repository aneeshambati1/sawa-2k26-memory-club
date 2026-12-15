import { handle } from "../../api/group-photos.ts";

export async function onRequest(context: { request: Request }): Promise<Response> {
  return handle(context.request);
}
