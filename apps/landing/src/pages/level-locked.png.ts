import type { APIRoute } from "astro";
import { levelPng } from "../server/levelPng";

export const GET: APIRoute = async () =>
  new Response(new Uint8Array(await levelPng(false)), { headers: { "Content-Type": "image/png" } });
