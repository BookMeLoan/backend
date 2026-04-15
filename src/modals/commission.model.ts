import mongoose, { Schema, Document } from 'mongoose';

export interface ICommission extends Document {
  loanId: mongoose.Types.ObjectId;
  lenderId: mongoose.Types.ObjectId;
  emiAmount: number;
  principalAmount: number;
  interestAmount: number;
  platformCommission: number;
  status: 'Paid' | 'Pending' | 'Failed';
  emiDate: Date;
}

const CommissionSchema: Schema = new Schema({
  loanId: { type: mongoose.Types.ObjectId, ref: 'Loan', required: true },
  lenderId: { type: mongoose.Types.ObjectId, ref: 'Lender', required: true },
  emiAmount: { type: Number, required: true },
  principalAmount: { type: Number, required: true },
  interestAmount: { type: Number, required: true },
  platformCommission: { type: Number, required: true },
  status: { type: String, enum: ['Paid', 'Pending', 'Failed'], default: 'Pending' },
  emiDate: { type: Date, required: true },
}, { timestamps: true });

export const Commission = mongoose.model<ICommission>('Commission', CommissionSchema);
