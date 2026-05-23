import { Router } from "express";
import { readSheet } from "./sheets.js";

const router = Router();

router.get("/runs", async (req, res, next) => {
  try {
    const sheetId = process.env["SHEET_ID_EVAL_LOG"];
    if (!sheetId) {
      res.status(500).json({ error: "SHEET_ID_EVAL_LOG is not set" });
      return;
    }

    const rows = await readSheet(sheetId, "eval_log!A:Z");

    if (rows.length === 0) {
      res.json({
        group_detected: null,
        metric_primary_label: null,
        metric_secondary_label: null,
        runs: [],
      });
      return;
    }

    const firstRow = rows[0]!;
    const headers = Object.keys(firstRow);

    let group: "G1" | "G2";
    let primaryLabel: string;
    let secondaryLabel: string;

    if (headers.includes("match_top1")) {
      group = "G1";
      primaryLabel = "match_top1_pct";
      secondaryLabel = "match_top3_pct";
    } else {
      group = "G2";
      primaryLabel = "match_count_close_pct";
      secondaryLabel = "match_quality_close_pct";
    }

    const grouped = new Map<string, Record<string, string>[]>();
    for (const row of rows) {
      const id = row["run_id"] ?? "unknown";
      if (!grouped.has(id)) grouped.set(id, []);
      grouped.get(id)!.push(row);
    }

    const runs = Array.from(grouped.entries()).map(([run_id, runRows]) => {
      const timestamps = runRows
        .map((r) => r["timestamp"])
        .filter(Boolean)
        .map((t) => new Date(t!).getTime())
        .filter((t) => !isNaN(t));
      const minTs =
        timestamps.length > 0 ? new Date(Math.min(...timestamps)).toISOString() : "";

      const total_cases = runRows.length;

      let accuracy_primary: number | null = null;
      let accuracy_secondary: number | null = null;
      let avg_quality_score: number | null = null;

      if (group === "G1") {
        const primaryTrue = runRows.filter(
          (r) => r["match_top1"]?.toUpperCase() === "TRUE",
        ).length;
        const secondaryTrue = runRows.filter(
          (r) => r["match_top3"]?.toUpperCase() === "TRUE",
        ).length;
        accuracy_primary = total_cases > 0 ? (primaryTrue / total_cases) * 100 : 0;
        accuracy_secondary =
          total_cases > 0 ? (secondaryTrue / total_cases) * 100 : 0;
      } else {
        const primaryTrue = runRows.filter(
          (r) => r["match_count_close"]?.toUpperCase() === "TRUE",
        ).length;
        const secondaryTrue = runRows.filter(
          (r) => r["match_quality_close"]?.toUpperCase() === "TRUE",
        ).length;
        accuracy_primary = total_cases > 0 ? (primaryTrue / total_cases) * 100 : 0;
        accuracy_secondary =
          total_cases > 0 ? (secondaryTrue / total_cases) * 100 : 0;

        const scores = runRows
          .map((r) => parseFloat(r["agent_quality_score"] ?? ""))
          .filter((n) => !isNaN(n));
        avg_quality_score =
          scores.length > 0
            ? scores.reduce((a, b) => a + b, 0) / scores.length
            : null;
      }

      const knowledge_version = runRows[0]?.["knowledge_version"] ?? "";

      return {
        run_id,
        timestamp: minTs,
        total_cases,
        accuracy_primary:
          accuracy_primary !== null ? Math.round(accuracy_primary * 10) / 10 : null,
        accuracy_secondary:
          accuracy_secondary !== null
            ? Math.round(accuracy_secondary * 10) / 10
            : null,
        avg_quality_score:
          avg_quality_score !== null
            ? Math.round(avg_quality_score * 100) / 100
            : null,
        knowledge_version,
      };
    });

    runs.sort((a, b) => {
      if (!a.timestamp) return -1;
      if (!b.timestamp) return 1;
      return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
    });

    res.json({
      group_detected: group,
      metric_primary_label: primaryLabel,
      metric_secondary_label: secondaryLabel,
      runs,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
