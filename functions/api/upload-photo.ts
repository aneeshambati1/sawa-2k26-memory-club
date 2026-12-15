import { handle } from "../../api/upload-photo.ts";

export async function onRequest(context: { request: Request }): Promise<Response> {
  return handle(context.request);
}
