import { handle } from "../../api/presign-upload.ts";

export async function onRequest(context: { request: Request }): Promise<Response> {
  return handle(context.request);
}
