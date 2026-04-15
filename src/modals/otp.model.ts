import mongoose, { Document, Schema } from "mongoose";

export interface IOtp extends Document {
  otp: string;
  mobile?: string; // optional
  email?: string; // optional
  expiresAt: Date;
  verified: boolean;
}

const otpSchema = new Schema<IOtp>(
  {
    otp: { type: String, required: true },
    mobile: {
      type: String,
      required: function () {
        return !this.email;
      },
    }, // required if email not present
    email: {
      type: String,
      required: function () {
        return !this.mobile;
      },
    }, // required if mobile not present
    expiresAt: { type: Date, required: true },
    verified: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// TTL index to auto-delete documents 180 second after the 'expiresAt' time
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 180 });

const Otp = mongoose.model<IOtp>("Otp", otpSchema);
export default Otp;
