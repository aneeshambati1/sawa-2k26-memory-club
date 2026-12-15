import { handle } from "../../api/presign-upload";

export async function onRequest(context: { request: Request }): Promise<Response> {
  return handle(context.request);
}
