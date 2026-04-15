import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import ApiError from "../utils/ApiError";
import { authorize } from "../middlewares/authMiddleware";
import { LoanApplication } from "../modals/loanApplication.model";
import { LoanOfferController } from "../public/loanOffer/loanOffer.controller";
import { LoanApplicationController } from "../public/loanApplication/loanApplication.contoller";

const createMockRes = () => {
  return {
    statusCode: 200,
    payload: undefined as any,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: any) {
      this.payload = body;
      return this;
    },
    setHeader() {
      return this;
    },
  };
};

test("authorize blocks non-admin access to admin routes", () => {
  const req: any = {
    user: {
      _id: "user-id",
      role: "user",
    },
  };
  const res: any = createMockRes();
  let nextCalled = false;

  const middleware = authorize("admin", "superadmin");
  middleware(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test("loan application details endpoint rejects access to other user's application", async () => {
  const originalFindById = (LoanApplication as any).findById;

  const ownerId = new mongoose.Types.ObjectId().toString();
  const callerId = new mongoose.Types.ObjectId().toString();
  const applicationId = new mongoose.Types.ObjectId().toString();

  (LoanApplication as any).findById = () => ({
    select: () => ({
      lean: async () => ({
        userId: ownerId,
      }),
    }),
  });

  const req: any = {
    params: { applicationId },
    user: { _id: callerId, role: "user" },
  };
  const res: any = createMockRes();
  let nextError: any;

  try {
    await LoanApplicationController.getLoanApplicationById(
      req,
      res,
      (error: any) => {
        nextError = error;
      }
    );
  } finally {
    (LoanApplication as any).findById = originalFindById;
  }

  assert.ok(nextError instanceof ApiError);
  assert.equal(nextError.statusCode, 403);
});

test("loan offer application endpoint rejects access to another user's application", async () => {
  const originalFindOne = (LoanApplication as any).findOne;

  const ownerId = new mongoose.Types.ObjectId().toString();
  const callerId = new mongoose.Types.ObjectId().toString();
  const applicationId = "APP-12345";

  (LoanApplication as any).findOne = () => ({
    lean: async () => ({
      _id: new mongoose.Types.ObjectId(),
      userId: ownerId,
    }),
  });

  const req: any = {
    params: { applicationId },
    query: {},
    user: { _id: callerId, role: "user" },
  };
  const res: any = createMockRes();
  let nextError: any;

  try {
    await LoanOfferController.getOffersForApplication(req, res, (error: any) => {
      nextError = error;
    });
  } finally {
    (LoanApplication as any).findOne = originalFindOne;
  }

  assert.ok(nextError instanceof ApiError);
  assert.equal(nextError.statusCode, 403);
});

