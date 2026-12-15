import { handle } from "../../api/community-upload";

export async function onRequest(context: { request: Request }): Promise<Response> {
  return handle(context.request);
}
