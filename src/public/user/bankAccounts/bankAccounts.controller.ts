import { Request, Response, NextFunction } from "express";
import { User, VerificationStatus } from "../../../modals/user.model";
import ApiError from "../../../utils/ApiError";
import ApiResponse from "../../../utils/ApiResponse";
import { bankAccountSchema } from "../../../utils/validate/updateUser.validate"; // Assuming a dedicated validation file

export async function validateBankAccount(accountData: {
  accountHolderName: string;
  accountNumber: string;
  ifscCode: string;
  bankName: string;
}): Promise<boolean> {
  // Step 1: Basic local check
  if (
    !accountData.accountNumber ||
    !accountData.ifscCode ||
    !accountData.accountHolderName ||
    !accountData.bankName
  ) {
    throw new ApiError(400, "All bank account fields are required.");
  }

  // Step 2: Simulate validation (always succeed)
  console.log(
    `Bank account ${accountData.accountNumber} validated successfully.`
  );
  return true;
}

export class BankAccountController {
  /**
   * @description Fetches all bank accounts for the currently logged-in user.
   * @route GET /api/users/me/bank-accounts
   */
  static async getAllBankAccounts(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const targetId = req.params.userId || req.user._id;
      const user = await User.findById(targetId).select("bankAccounts").lean();
      if (!user) {
        throw new ApiError(404, "User not found.");
      }

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            user.bankAccounts,
            "Bank accounts fetched successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Adds a new bank account to the logged-in user's profile.
   * @route POST /api/users/me/bank-accounts
   */
  static async addBankAccount(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      // Step 1: Validate input schema
      const { error, value: newAccountData } = bankAccountSchema.validate(
        req.body
      );
      if (error) {
        throw new ApiError(
          400,
          `Validation failed: ${error.details.map((d) => d.message).join(", ")}`
        );
      }

      // Step 2: Validate bank account externally (always returns true)
      await validateBankAccount(newAccountData);

      // Step 3: Fetch user
      const user = await User.findById(req.user._id);
      if (!user) throw new ApiError(404, "User not found.");

      // Step 4: Check for duplicate account number
      const accountExists = user.bankAccounts.some(
        (acc) => acc.accountNumber === newAccountData.accountNumber
      );
      if (accountExists) {
        throw new ApiError(
          400,
          "This bank account number has already been added to your profile."
        );
      }

      // Step 5: Set default if first account or handle isDefault flag
      if (user.bankAccounts.length === 0) {
        newAccountData.isDefault = true;
      } else if (newAccountData.isDefault) {
        user.bankAccounts.forEach((acc) => (acc.isDefault = false));
      }

      // Step 6: Mark as verified immediately
      newAccountData.verificationStatus = "verified";
      newAccountData.verifiedAt = new Date();
      newAccountData.rejectionReason = undefined;

      // Step 7: Add new account and save
      user.bankAccounts.push(newAccountData);
      await user.save();

      const createdAccount = user.bankAccounts[user.bankAccounts.length - 1];

      // Step 8: Return response
      return res
        .status(201)
        .json(
          new ApiResponse(
            201,
            createdAccount,
            "Bank account added successfully and verified."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Deletes a specific bank account for the logged-in user.
   * @route DELETE /api/users/me/bank-accounts/:accountId
   */ static async deleteBankAccount(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { accountId } = req.params;

      const user = await User.findById(req.user._id);
      if (!user) {
        throw new ApiError(404, "User not found.");
      }

      // Find index of the bank account to remove
      const index = user.bankAccounts.findIndex(
        (account) => account._id?.toString() === accountId
      );

      if (index === -1) {
        throw new ApiError(404, "Bank account not found.");
      }

      // Remove from array
      user.bankAccounts.splice(index, 1);

      // Save updated user
      await user.save();

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            { id: accountId },
            "Bank account deleted successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * now it always make verified
   * @description Marks a specific bank account as verified.
   * @route PATCH /api/users/me/bank-accounts/:accountId/verify
   */
  static async verifyBankAccount(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { accountId } = req.params;

      const user = await User.findById(req.user._id);
      if (!user) {
        throw new ApiError(404, "User not found.");
      }

      // Find the bank account by _id
      const accountToVerify = user.bankAccounts.find(
        (account) => account._id?.toString() === accountId
      );

      if (!accountToVerify) {
        throw new ApiError(404, "Bank account not found.");
      }

      if (accountToVerify.verificationStatus === VerificationStatus.VERIFIED) {
        throw new ApiError(400, "This bank account is already verified.");
      }

      // Mark as verified
      accountToVerify.verificationStatus = VerificationStatus.VERIFIED;
      accountToVerify.verifiedAt = new Date();
      accountToVerify.rejectionReason = undefined;

      await user.save();

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            accountToVerify,
            "Bank account has been successfully verified."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Sets a specific bank account as the default for the user.
   * @route PATCH /api/users/me/bank-accounts/:accountId/default
   */
  static async setDefaultBankAccount(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { accountId } = req.params;

      const user = await User.findById(req.user._id);
      if (!user) {
        throw new ApiError(404, "User not found.");
      }

      // Find the bank account by _id
      const accountToSetDefault = user.bankAccounts.find(
        (account) => account._id?.toString() === accountId
      );

      if (!accountToSetDefault) {
        throw new ApiError(404, "Bank account not found.");
      }

      // Reset all other accounts' isDefault to false
      user.bankAccounts.forEach((account) => {
        account.isDefault = false;
      });

      // Set the selected account as default
      accountToSetDefault.isDefault = true;

      await user.save();

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            accountToSetDefault,
            "Bank account has been set as default successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }
}
