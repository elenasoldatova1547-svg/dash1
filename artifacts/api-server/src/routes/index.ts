import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import runsRouter from "./runs.js";
import decisionsRouter from "./decisions.js";
import triggerEvalRouter from "./triggerEval.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(runsRouter);
router.use(decisionsRouter);
router.use(triggerEvalRouter);

export default router;
