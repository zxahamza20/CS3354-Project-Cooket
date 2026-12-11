import { supabase } from "../db/client.js";

export async function requireUser(req, res, next) {
  if (!supabase) {
    return res.status(503).json({ error: "Login is not set up on the server" });
  }

  const token = req.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) {
    return res.status(401).json({ error: "Please sign in to continue" });
  }

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) {
    return res.status(401).json({ error: "Your sign-in has expired, please sign in again" });
  }

  req.user = data.user;
  next();
}
