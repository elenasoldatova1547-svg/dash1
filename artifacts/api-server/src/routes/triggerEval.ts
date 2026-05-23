import { Router } from "express";

const router = Router();

router.post("/trigger-eval", async (req, res, next) => {
  try {
    const webhookUrl = process.env["N8N_WEBHOOK_URL"];
    if (!webhookUrl) {
      res.status(500).json({ status: "error", message: "N8N_WEBHOOK_URL is not set" });
      return;
    }
    await fetch(webhookUrl, { method: "POST" });
    res.json({ status: "triggered", timestamp: new Date().toISOString() });
  } catch (err) {
    const error = err as Error;
    res.json({ status: "error", message: error.message });
  }
});

export default router;
