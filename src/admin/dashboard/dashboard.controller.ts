import { Request, Response, NextFunction } from "express";
import { User } from "../../modals/user.model";
import { Lender, LenderAccountStatus } from "../../modals/lender.model";
import {
    LoanApplication,
    LoanApplicationStatus,
} from "../../modals/loanApplication.model";
import { LoanOffer, LoanOfferStatus } from "../../modals/loanOffer.model";
import {
    Transaction,
    TransactionStatus,
} from "../../modals/transaction.model";
import type { Model } from "mongoose";
// Calculate percentage change
const calcPercentageChange = (current: number, previous: number) => {
    if (previous === 0) return current === 0 ? 0 : 100;
    return ((current - previous) / previous) * 100;
};

const toStartOfDay = (date: Date) => {
    const normalized = new Date(date);
    normalized.setHours(0, 0, 0, 0);
    return normalized;
};

const toEndOfDay = (date: Date) => {
    const normalized = new Date(date);
    normalized.setHours(23, 59, 59, 999);
    return normalized;
};

const addDays = (date: Date, days: number) => {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
};

const formatDateKey = (date: Date) => date.toISOString().slice(0, 10);

const buildDateLabels = (start: Date, end: Date) => {
    const labels: string[] = [];
    const current = new Date(start);
    while (current <= end) {
        labels.push(formatDateKey(current));
        current.setDate(current.getDate() + 1);
    }
    return labels;
};

const aggregateCountByDate = async <T>(
    model: Model<T>,
    match: Record<string, any>,
    dateField: string = "createdAt"
) => {
    const rows = await model.aggregate([
        { $match: match },
        {
            $group: {
                _id: {
                    $dateToString: { format: "%Y-%m-%d", date: `$${dateField}` },
                },
                count: { $sum: 1 },
            },
        },
        { $sort: { _id: 1 } },
    ]);
    const map: Record<string, number> = {};
    rows.forEach((row: any) => {
        map[row._id] = row.count;
    });
    return map;
};

const aggregateSumByDate = async <T>(
    model: Model<T>,
    match: Record<string, any>,
    sumField: string,
    dateField: string = "createdAt"
) => {
    const rows = await model.aggregate([
        { $match: match },
        {
            $group: {
                _id: {
                    $dateToString: { format: "%Y-%m-%d", date: `$${dateField}` },
                },
                total: { $sum: `$${sumField}` },
            },
        },
        { $sort: { _id: 1 } },
    ]);
    const map: Record<string, number> = {};
    rows.forEach((row: any) => {
        map[row._id] = row.total;
    });
    return map;
};

export const getDashboardStats = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const queryStart = req.query.startDate as string;
        const queryEnd = req.query.endDate as string;

        const now = new Date();
        const start = toStartOfDay(
            queryStart
                ? new Date(queryStart)
                : new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
        );
        const end = toEndOfDay(queryEnd ? new Date(queryEnd) : now);

        // Previous period calculation
        const daysDiff = Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
        const prevEnd = toEndOfDay(addDays(start, -1));
        const prevStart = toStartOfDay(addDays(prevEnd, -(daysDiff - 1)));

        const range = { start, end };
        const prevRange = { start: prevStart, end: prevEnd };
        const labels = buildDateLabels(start, end);

        const createdAtRange = { createdAt: { $gte: range.start, $lte: range.end } };
        const createdAtPrevRange = { createdAt: { $gte: prevRange.start, $lte: prevRange.end } };

        const [
            usersByDate,
            lendersByDate,
            transactionsByDate,
            emiByDate,
            loanApplicationsByDate,
            loanOffersByDate,
            usersList,
            lendersList,
            totalUsersPrevious,
            totalLendersPrevious,
            verifiedUsers,
            verifiedLenders,
            totalApplications,
            pendingApplications,
            prevTotalApplications,
            loanOffersAgg,
            transactionsPrevCount,
            transactionStatusAgg,
            emiPreviousAgg,
            loanStatusAgg,
            recentApplications,
        ] = await Promise.all([
            aggregateCountByDate(User, createdAtRange),
            aggregateCountByDate(Lender, createdAtRange),
            aggregateCountByDate(Transaction, createdAtRange),
            aggregateSumByDate(
                Transaction,
                {
                    ...createdAtRange,
                    status: TransactionStatus.SUCCESSFUL,
                },
                "amount.total"
            ),
            aggregateCountByDate(LoanApplication, createdAtRange),
            aggregateCountByDate(LoanOffer, createdAtRange),
            User.find(createdAtRange, {
                name: 1,
                email: 1,
                isPhoneVerified: 1,
                isEmailVerified: 1,
                createdAt: 1,
                _id: 1,
            })
                .sort({ createdAt: -1 })
                .limit(8)
                .lean(),
            Lender.find(createdAtRange, {
                email: 1,
                phone: 1,
                verificationStatus: 1,
                accountStatus: 1,
                createdAt: 1,
                _id: 1,
            })
                .sort({ createdAt: -1 })
                .limit(8)
                .lean(),
            User.countDocuments(createdAtPrevRange),
            Lender.countDocuments(createdAtPrevRange),
            User.countDocuments({ ...createdAtRange, isPhoneVerified: true }),
            Lender.countDocuments({
                ...createdAtRange,
                accountStatus: LenderAccountStatus.ACTIVE,
            }),
            LoanApplication.countDocuments(createdAtRange),
            LoanApplication.countDocuments({
                ...createdAtRange,
                status: LoanApplicationStatus.SUBMITTED,
            }),
            LoanApplication.countDocuments(createdAtPrevRange),
            LoanOffer.aggregate([
                { $match: createdAtRange },
                {
                    $group: {
                        _id: null,
                        totalOffers: { $sum: 1 },
                        totalAmount: { $sum: "$offerDetails.offeredAmount" },
                        approvedOffers: {
                            $sum: {
                                $cond: [
                                    { $eq: ["$status", LoanOfferStatus.ACCEPTED] },
                                    1,
                                    0,
                                ],
                            },
                        },
                        avgInterestRate: { $avg: "$offerDetails.interestRate" },
                    },
                },
            ]),
            Transaction.countDocuments(createdAtPrevRange),
            Transaction.aggregate([
                { $match: createdAtRange },
                {
                    $group: {
                        _id: "$status",
                        count: { $sum: 1 },
                        totalAmount: { $sum: "$amount.total" },
                    },
                },
            ]),
            Transaction.aggregate([
                {
                    $match: {
                        ...createdAtPrevRange,
                        status: TransactionStatus.SUCCESSFUL,
                    },
                },
                {
                    $group: {
                        _id: null,
                        total: { $sum: "$amount.total" },
                    },
                },
            ]),
            LoanApplication.aggregate([
                { $match: createdAtRange },
                {
                    $group: {
                        _id: "$status",
                        count: { $sum: 1 },
                    },
                },
            ]),
            LoanApplication.find(createdAtRange, {
                applicationId: 1,
                status: 1,
                requestedLoan: 1,
                applicantSnapshot: 1,
                createdAt: 1,
            })
                .sort({ createdAt: -1 })
                .limit(6)
                .lean(),
        ]);

        const usersChartData = labels.map((label) => usersByDate[label] ?? 0);
        const lendersChartData = labels.map((label) => lendersByDate[label] ?? 0);
        const transactionsChartData = labels.map(
            (label) => transactionsByDate[label] ?? 0
        );
        const emiChartData = labels.map((label) => emiByDate[label] ?? 0);
        const loanApplicationsChartData = labels.map(
            (label) => loanApplicationsByDate[label] ?? 0
        );
        const loanOffersChartData = labels.map(
            (label) => loanOffersByDate[label] ?? 0
        );

        const totalUsersCurrent = usersChartData.reduce((a, b) => a + b, 0);
        const totalLendersCurrent = lendersChartData.reduce((a, b) => a + b, 0);
        const totalTransactionsCurrent = transactionsChartData.reduce(
            (a, b) => a + b,
            0
        );

        const loanStats = loanOffersAgg[0] || {
            totalOffers: 0,
            totalAmount: 0,
            approvedOffers: 0,
            avgInterestRate: 0,
        };

        const transactionStatusMap: Record<string, { count: number; totalAmount: number }> = {};
        (transactionStatusAgg || []).forEach((row: any) => {
            transactionStatusMap[row._id] = {
                count: row.count,
                totalAmount: row.totalAmount,
            };
        });

        const successfulTransactions =
            transactionStatusMap[TransactionStatus.SUCCESSFUL]?.count || 0;
        const pendingTransactions =
            transactionStatusMap[TransactionStatus.PENDING]?.count || 0;
        const failedTransactions =
            transactionStatusMap[TransactionStatus.FAILED]?.count || 0;
        const totalSuccessfulAmount =
            transactionStatusMap[TransactionStatus.SUCCESSFUL]?.totalAmount || 0;

        const totalEMICurrent = emiChartData.reduce((a, b) => a + b, 0);
        const totalEMIPrevious = emiPreviousAgg[0]?.total || 0;

        const applicationStatusMap: Record<string, number> = {};
        (loanStatusAgg || []).forEach((row: any) => {
            applicationStatusMap[row._id] = row.count;
        });

        const percentageUsersChange = calcPercentageChange(
            totalUsersCurrent,
            totalUsersPrevious
        );
        const percentageLendersChange = calcPercentageChange(
            totalLendersCurrent,
            totalLendersPrevious
        );
        const percentageLoansChange = calcPercentageChange(
            totalApplications,
            prevTotalApplications
        );
        const percentageTransactionsChange = calcPercentageChange(
            totalTransactionsCurrent,
            transactionsPrevCount
        );
        const percentageEMIChange = calcPercentageChange(
            totalEMICurrent,
            totalEMIPrevious
        );

        return res.status(200).json({
            statusCode: 200,
            success: true,
            message: "Dashboard data fetched",
            data: {
                range: {
                    startDate: formatDateKey(start),
                    endDate: formatDateKey(end),
                    days: labels.length,
                    labels,
                },
                users: {
                    totalCurrent: totalUsersCurrent,
                    verifiedUsers,
                    totalPrevious: totalUsersPrevious,
                    percentageChange: Number(percentageUsersChange.toFixed(2)),
                    chartData: usersChartData,
                    list: usersList,
                },
                lenders: {
                    totalCurrent: totalLendersCurrent,
                    verifiedLenders: verifiedLenders,
                    totalPrevious: totalLendersPrevious,
                    percentageChange: Number(percentageLendersChange.toFixed(2)),
                    chartData: lendersChartData,
                    list: lendersList,
                },
                loans: {
                    totalApplications,
                    pendingApplications,
                    totalLoanOffers: loanStats.totalOffers,
                    approvedOffers: loanStats.approvedOffers,
                    totalOfferedAmount: loanStats.totalAmount,
                    avgInterestRate: Number(
                        (loanStats.avgInterestRate || 0).toFixed(2)
                    ),
                    percentageLoansChange: Number(percentageLoansChange.toFixed(2)),
                    applicationsByStatus: applicationStatusMap,
                    applicationsChartData: loanApplicationsChartData,
                    offersChartData: loanOffersChartData,
                },
                transactions: {
                    totalCurrent: totalTransactionsCurrent,
                    totalPrevious: transactionsPrevCount,
                    percentageChange: Number(percentageTransactionsChange.toFixed(2)),
                    chartData: transactionsChartData,
                    successfulTransactions,
                    pendingTransactions,
                    failedTransactions,
                    totalSuccessfulAmount,
                    successRate: totalTransactionsCurrent
                        ? Number(
                            ((successfulTransactions / totalTransactionsCurrent) * 100).toFixed(2)
                        )
                        : 0,
                },
                emi: {
                    totalCurrent: totalEMICurrent,
                    totalPrevious: totalEMIPrevious,
                    percentageChange: Number(percentageEMIChange.toFixed(2)),
                    chartData: emiChartData,
                },
                recentApplications,

            },
        });
    } catch (error) {
        next(error);
    }
};
