import { Request, Response, NextFunction } from "express";
import { User } from "../../../modals/user.model";
import ApiError from "../../../utils/ApiError";
import ApiResponse from "../../../utils/ApiResponse";
import {
  addressSchema,
  updateAddressSchema,
} from "../../../utils/validate/updateUser.validate"; // Assuming a dedicated validation file

// A mock service for interacting with the User model
const userService = {
  findById: (id: string) => User.findById(id),
};

export class AddressController {
  /**
   * @description Fetches all addresses for the currently logged-in user.
   * @route GET /api/users/me/addresses
   */
  static async getAllAddresses(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const targetId = req.params.userId || req.user._id;
      const user = await userService
        .findById(targetId)
        .select("addresses")
        .lean();
      if (!user) {
        throw new ApiError(404, "User not found.");
      }

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            user.addresses,
            "Addresses fetched successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Adds a new address to the logged-in user's profile.
   * @route POST /api/users/me/addresses
   */
  static async addAddress(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      // Step 1: Validate input
      const { error, value: newAddressData } = addressSchema.validate(req.body);
      if (error) {
        throw new ApiError(
          400,
          `Validation failed: ${error.details.map((d) => d.message).join(", ")}`
        );
      }

      // Step 2: Fetch user
      const user = await userService.findById(req.user._id);
      if (!user) {
        throw new ApiError(404, "User not found.");
      }

      // Step 3: Set default logic
      if (user.addresses.length === 0) {
        // First address added → automatically default
        newAddressData.isDefault = true;
      } else if (newAddressData.isDefault) {
        // If user explicitly wants this to be default, unset others
        user.addresses.forEach((addr) => (addr.isDefault = false));
      }

      // Step 4: Add new address and save
      user.addresses.push(newAddressData);
      await user.save();

      const createdAddress = user.addresses[user.addresses.length - 1];

      // Step 5: Return response
      return res
        .status(201)
        .json(
          new ApiResponse(201, createdAddress, "Address added successfully.")
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Updates a specific address for the logged-in user.
   * @route PUT /api/users/me/addresses/:addressId
   */
  static async updateAddress(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { addressId } = req.params;
      const { error, value: updatedAddressData } = updateAddressSchema.validate(
        req.body
      );

      if (error) {
        throw new ApiError(
          400,
          `Validation failed: ${error.details.map((d) => d.message).join(", ")}`
        );
      }

      const user = await userService.findById(req.user._id);
      if (!user) {
        throw new ApiError(404, "User not found.");
      }

      const addressToUpdate = user.addresses.find(
        (address) => address._id?.toString() === addressId
      );

      if (!addressToUpdate) {
        throw new ApiError(404, "Address not found.");
      }

      // Business Logic: Handle the 'isDefault' flag
      if (updatedAddressData.isDefault) {
        user.addresses.forEach((addr) => {
          // Unset other defaults, but check that we're not unsetting the one we're currently updating
          if (addr.isDefault && String(addr._id) !== addressId) {
            addr.isDefault = false;
          }
        });
      }

      Object.assign(addressToUpdate, updatedAddressData);
      await user.save();

      return res
        .status(200)
        .json(
          new ApiResponse(200, addressToUpdate, "Address updated successfully.")
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Deletes a specific address for the logged-in user.
   * @route DELETE /api/users/me/addresses/:addressId
   */
  static async deleteAddress(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { addressId } = req.params;

      const user = await userService.findById(req.user._id);
      if (!user) {
        throw new ApiError(404, "User not found.");
      }

      // Find the index of the address to remove
      const index = user.addresses.findIndex(
        (address) => address._id?.toString() === addressId
      );

      if (index === -1) {
        throw new ApiError(404, "Address not found.");
      }

      // Remove the address from the array
      user.addresses.splice(index, 1);

      // Save the updated user
      await user.save();

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            { id: addressId },
            "Address deleted successfully."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * @description Sets a specific address as the default for the logged-in user.
   * @route PATCH /api/users/me/addresses/:addressId/set-default
   */
  static async setDefaultAddress(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { addressId } = req.params;

      const user = await userService.findById(req.user._id);
      if (!user) {
        throw new ApiError(404, "User not found.");
      }

      // Track if we found the address
      let addressFound = false;

      user.addresses.forEach((addr) => {
        if (addr._id?.toString() === addressId) {
          addr.isDefault = true;
          addressFound = true;
        } else {
          addr.isDefault = false;
        }
      });

      if (!addressFound) {
        throw new ApiError(404, "Address not found.");
      }

      // Save updated user
      await user.save();

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            user.addresses,
            "Default address has been updated."
          )
        );
    } catch (error) {
      next(error);
    }
  }

  /**
   * add only by admin or system
   * @description Verifies or updates verification status of a specific address.
   * @route PATCH /api/users/me/addresses/:addressId/verify
   */
  static async verifyAddressStatus(
    req: Request | any,
    res: Response,
    next: NextFunction
  ) {
    try {
      const { addressId } = req.params;
      const { verificationStatus, rejectionReason } = req.body;

      // Validate input
      if (
        !Object.values(["pending", "verified", "rejected"]).includes(
          verificationStatus
        )
      ) {
        throw new ApiError(
          400,
          "Invalid verification status. Must be 'pending', 'verified', or 'rejected'."
        );
      }

      const user = await userService.findById(req.user._id);
      if (!user) {
        throw new ApiError(404, "User not found.");
      }

      const address = user.addresses.find(
        (a) => a._id?.toString() === addressId
      );

      if (!address) {
        throw new ApiError(404, "Address not found.");
      }

      // Update fields based on status
      address.verificationStatus = verificationStatus;

      if (verificationStatus === "verified") {
        address.verifiedAt = new Date();
        address.rejectionReason = undefined;
      } else if (verificationStatus === "rejected") {
        address.verifiedAt = undefined;
        address.rejectionReason =
          rejectionReason || "Rejected without a specified reason.";
      } else {
        // Reset both if pending
        address.verifiedAt = undefined;
        address.rejectionReason = undefined;
      }

      await user.save();

      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            address,
            `Address verification status updated to '${verificationStatus}'.`
          )
        );
    } catch (error) {
      next(error);
    }
  }
}
