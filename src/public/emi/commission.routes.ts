import { Router } from 'express';
import { getCommissionSummary, getCommissionList } from './commission.controller';

const router = Router();

router.get('/summary', getCommissionSummary);
router.get('/list', getCommissionList);

export default router;
