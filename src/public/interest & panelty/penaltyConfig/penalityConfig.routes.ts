import { Router } from 'express';
import {PenaltyConfigController} from "./penaltyConfig.controller"
import { asyncHandler } from "../../../utils/asyncHandler";
import { authenticateToken } from "../../../middlewares/authMiddleware";

const { 
    createPenaltyConfig, 
    getAllPenaltyConfigs,
    getPenaltyConfigById,
    updatePenaltyConfig,
    deletePenaltyConfig
    } = PenaltyConfigController;

const router = Router();

router.post('/', asyncHandler(createPenaltyConfig));
router.get('/', asyncHandler(getAllPenaltyConfigs));
router.get('/:id', asyncHandler(getPenaltyConfigById));
router.put('/:id', asyncHandler(updatePenaltyConfig));
router.delete('/:id', asyncHandler(deletePenaltyConfig));

export default router;
