import { handle } from "../../api/upload-photo";

export async function onRequest(context: { request: Request }): Promise<Response> {
  return handle(context.request);
}
