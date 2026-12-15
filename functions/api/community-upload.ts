import { handle } from "../../api/community-upload.ts";

export async function onRequest(context: { request: Request }): Promise<Response> {
  return handle(context.request);
}
