import { Router } from "express";
import { readSheet } from "./sheets.js";

const router = Router();

router.get("/decisions", async (req, res, next) => {
  try {
    const sheetId = process.env["SHEET_ID_DECISIONS"];
    if (!sheetId) {
      res.status(500).json({ error: "SHEET_ID_DECISIONS is not set" });
      return;
    }

    const [decisionRows, escalationRows] = await Promise.all([
      readSheet(sheetId, "decisions!A:Z"),
      readSheet(sheetId, "escalations!A:Z").catch(() => [] as Record<string, string>[]),
    ]);

    const escalatedCaseIds = new Set(
      escalationRows.map((r) => r["case_id"]).filter(Boolean),
    );

    const escalationReasonMap = new Map<string, string>();
    for (const r of escalationRows) {
      if (r["case_id"]) {
        escalationReasonMap.set(r["case_id"]!, r["reason"] ?? "");
      }
    }

    const firstRow = decisionRows[0];
    const headers = firstRow ? Object.keys(firstRow) : [];

    let group: "G1" | "G2" | null = null;
    if (headers.includes("agent_top1_icd")) group = "G1";
    else if (headers.includes("agent_recommendations_count")) group = "G2";

    const taggedRows = decisionRows.map((row) => ({
      ...row,
      is_flagged: escalatedCaseIds.has(row["case_id"] ?? ""),
      escalation_reason: escalationReasonMap.get(row["case_id"] ?? "") ?? "",
    }));

    const sorted = [...taggedRows].sort((a, b) => {
      const ta = new Date(a["timestamp"] ?? "").getTime();
      const tb = new Date(b["timestamp"] ?? "").getTime();
      if (isNaN(ta) && isNaN(tb)) return 0;
      if (isNaN(ta)) return 1;
      if (isNaN(tb)) return -1;
      return tb - ta;
    });

    const recent_decisions = sorted.slice(0, 20);
    const total_decisions = decisionRows.length;

    let avg_confidence: number | null = null;
    let avg_quality_score: number | null = null;
    let most_common_label: string | null = null;
    let high_severity_count: number | null = null;

    if (group === "G1") {
      const confidences = decisionRows
        .map((r) => parseFloat(r["agent_confidence"] ?? ""))
        .filter((n) => !isNaN(n));
      avg_confidence =
        confidences.length > 0
          ? Math.round((confidences.reduce((a, b) => a + b, 0) / confidences.length) * 100) / 100
          : null;

      const labelCounts = new Map<string, number>();
      for (const r of decisionRows) {
        const label = r["agent_top1_icd"];
        if (label) labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
      }
      let maxCount = 0;
      for (const [label, count] of labelCounts) {
        if (count > maxCount) {
          maxCount = count;
          most_common_label = label;
        }
      }
    } else if (group === "G2") {
      const scores = decisionRows
        .map((r) => parseFloat(r["agent_quality_score"] ?? ""))
        .filter((n) => !isNaN(n));
      avg_quality_score =
        scores.length > 0
          ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100
          : null;

      const severityCounts = new Map<string, number>();
      for (const r of decisionRows) {
        const s = r["agent_top_severity"];
        if (s) severityCounts.set(s, (severityCounts.get(s) ?? 0) + 1);
      }
      let maxCount = 0;
      for (const [label, count] of severityCounts) {
        if (count > maxCount) {
          maxCount = count;
          most_common_label = label;
        }
      }

      high_severity_count = decisionRows.filter(
        (r) => r["agent_top_severity"] === "high",
      ).length;
    }

    const confidenceValues = group === "G1"
      ? decisionRows.map((r) => parseFloat(r["agent_confidence"] ?? "")).filter((n) => !isNaN(n))
      : decisionRows.map((r) => parseFloat(r["agent_quality_score"] ?? "")).filter((n) => !isNaN(n));

    const conf_min = confidenceValues.length > 0 ? Math.min(...confidenceValues) : null;
    const conf_max = confidenceValues.length > 0 ? Math.max(...confidenceValues) : null;

    res.json({
      group_detected: group,
      recent_decisions,
      aggregates: {
        total_decisions,
        avg_confidence,
        avg_quality_score,
        most_common_label,
        most_common_label_count: (() => {
          if (!most_common_label) return 0;
          if (group === "G1") {
            return decisionRows.filter(
              (r) => r["agent_top1_icd"] === most_common_label,
            ).length;
          }
          return decisionRows.filter(
            (r) => r["agent_top_severity"] === most_common_label,
          ).length;
        })(),
        high_severity_count,
        escalations_count: escalationRows.length,
        conf_min,
        conf_max,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
