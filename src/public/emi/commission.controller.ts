import { Request, Response } from 'express';
import { Commission } from '../../modals/commission.model';

// Get Commission Summary
export const getCommissionSummary = async (req: Request, res: Response) => {
  try {
    const { lenderId } = req.query;
    let match: any = {};
    if (lenderId) match.lenderId = lenderId;

    const summary = await Commission.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$lenderId',
          totalEMI: { $sum: '$emiAmount' },
          totalInterest: { $sum: '$interestAmount' },
          totalPrincipal: { $sum: '$principalAmount' },
          totalCommission: { $sum: '$platformCommission' },
        }
      }
    ]);

    res.json({ success: true, data: summary });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};

// Get Commission List
export const getCommissionList = async (req: Request, res: Response) => {
  try {
    const commissions = await Commission.find().populate('loanId', 'loanAmount status').populate('lenderId', 'name');
    res.json({ success: true, data: commissions });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};
