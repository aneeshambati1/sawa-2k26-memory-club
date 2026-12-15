import { handle } from "../../api/manage-participant";

export async function onRequest(context: { request: Request }): Promise<Response> {
  return handle(context.request);
}
