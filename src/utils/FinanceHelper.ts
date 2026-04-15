import { ILoan } from "../modals/loan.model"; // Assuming ILoan is exported

export interface AmortizationEntry {
  emiNumber: number;
  dueDate: Date;
  openingBalance: number;
  emiAmount: number;
  principal: number;
  interest: number;
  closingBalance: number;
}

/**
 * Calculates the full amortization schedule for a loan.
 * NOTE: This is a simplified calculation assuming a standard reducing balance.
 * Real-world calculations might need to handle pre-payments, fees, etc.
 */
export function calculateAmortizationSchedule(
  loan: ILoan
): AmortizationEntry[] {
  const schedule: AmortizationEntry[] = [];
  let currentBalance = loan.loanDetails.principalAmount;
  const monthlyRate = loan.loanDetails.interestRate / 12 / 100;
  const emiAmount = loan.loanDetails.emiAmount;
  const startDate = loan.disbursalDetails?.disbursalDate || new Date(); // Use disbursal date as start

  for (let i = 1; i <= loan.loanDetails.tenureMonths; i++) {
    const interestForMonth = currentBalance * monthlyRate;
    let principalForMonth = emiAmount - interestForMonth;

    // Adjust final payment if needed due to rounding
    if (i === loan.loanDetails.tenureMonths) {
      principalForMonth = currentBalance;
      // Adjust final EMI slightly if necessary
      // emiAmount = principalForMonth + interestForMonth;
    }

    const openingBalance = currentBalance;
    currentBalance -= principalForMonth;
    // Ensure closing balance doesn't go below zero due to floating point issues
    const closingBalance = Math.max(0, currentBalance);

    const dueDate = new Date(startDate);
    dueDate.setMonth(startDate.getMonth() + i);

    schedule.push({
      emiNumber: i,
      dueDate,
      openingBalance: parseFloat(openingBalance.toFixed(2)),
      emiAmount: parseFloat(emiAmount.toFixed(2)),
      principal: parseFloat(principalForMonth.toFixed(2)),
      interest: parseFloat(interestForMonth.toFixed(2)),
      closingBalance: parseFloat(closingBalance.toFixed(2)),
    });

    // Update balance for next iteration using the precise (non-rounded) value
    currentBalance = closingBalance;
  }

  return schedule;
}
