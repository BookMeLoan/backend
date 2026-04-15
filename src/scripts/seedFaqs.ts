import mongoose from "mongoose";
import connectDB from "../config/database";
import { Faq } from "../modals/faq.model";
import { FaqCategory } from "../modals/faqcategory.model";

type SeedCategory = {
  name: string;
  description: string;
};

type SeedFaq = {
  category: string;
  question: string;
  answer: string;
  isActive?: boolean;
};

const categories: SeedCategory[] = [
  {
    name: "Loan Application",
    description:
      "Understand eligibility, documents, and the steps to submit a loan request.",
  },
  {
    name: "KYC & Verification",
    description:
      "Know what documents are required and how verification works.",
  },
  {
    name: "Offers & Disbursal",
    description:
      "Track offer updates, approvals, and how disbursal timelines work.",
  },
  {
    name: "EMI & Repayment",
    description:
      "Learn about repayment schedules, prepayment, and late fees.",
  },
  {
    name: "App & Account",
    description:
      "Help with login, profile updates, and app-related troubleshooting.",
  },
  {
    name: "Security & Support",
    description:
      "Security practices, data handling, and how to reach support.",
  },
];

const faqs: SeedFaq[] = [
  {
    category: "Loan Application",
    question: "How do I apply for a loan in the app?",
    answer:
      "Open the loan type you need, fill the requested amount and tenure, upload documents, and submit. You can track the status in Loan Status.",
  },
  {
    category: "Loan Application",
    question: "What documents are required for a loan request?",
    answer:
      "You need income proof and the latest bank statement. Additional documents may be requested after review.",
  },
  {
    category: "Loan Application",
    question: "Can I edit a loan request after submitting?",
    answer:
      "For most cases, you can submit an update request from support. The admin team may reopen your application for corrections.",
  },
  {
    category: "KYC & Verification",
    question: "Why is KYC required before applying?",
    answer:
      "KYC helps verify identity and reduces fraud. It also speeds up approvals with lenders.",
  },
  {
    category: "KYC & Verification",
    question: "What if my KYC is rejected?",
    answer:
      "You will receive a reason for rejection. Re-upload the correct documents and submit again.",
  },
  {
    category: "Offers & Disbursal",
    question: "When will I receive loan offers?",
    answer:
      "Offers are usually available shortly after verification. You will see updates in the Loan Status screen.",
  },
  {
    category: "Offers & Disbursal",
    question: "How long does disbursal take after acceptance?",
    answer:
      "Disbursal timelines vary by lender but are typically 1–3 business days after acceptance.",
  },
  {
    category: "EMI & Repayment",
    question: "Where can I see my repayment schedule?",
    answer:
      "Go to Loan Status or Active Loans to view EMI schedules and upcoming payments.",
  },
  {
    category: "EMI & Repayment",
    question: "Can I prepay or close a loan early?",
    answer:
      "Many lenders allow prepayment. Check the loan offer terms or ask support.",
  },
  {
    category: "EMI & Repayment",
    question: "What happens if I miss an EMI?",
    answer:
      "Late payments may attract penalties based on policy. Contact support if you need an extension.",
  },
  {
    category: "App & Account",
    question: "I cannot log in. What should I do?",
    answer:
      "Make sure your phone/email is correct, request a new OTP, and try again. If the issue persists, contact support.",
  },
  {
    category: "App & Account",
    question: "How do I update my profile details?",
    answer:
      "Go to Edit Profile, update your details, and save. Changes reflect immediately.",
  },
  {
    category: "Security & Support",
    question: "Is my data secure?",
    answer:
      "Yes. Your data is encrypted in transit and at rest. Access is restricted to authorized systems only.",
  },
  {
    category: "Security & Support",
    question: "How can I reach support?",
    answer:
      "Use the Help & Support screen to chat or raise a ticket. We respond within 24 hours.",
  },
];

const seedFaqs = async () => {
  await connectDB();

  const categoryMap = new Map<string, mongoose.Types.ObjectId>();

  for (const category of categories) {
    const doc = await FaqCategory.findOneAndUpdate(
      { name: category.name },
      { $set: { ...category } },
      { upsert: true, new: true }
    );
    categoryMap.set(category.name, doc._id);
  }

  for (const faq of faqs) {
    const categoryId = categoryMap.get(faq.category);
    if (!categoryId) continue;
    await Faq.findOneAndUpdate(
      { question: faq.question, category: categoryId },
      {
        $set: {
          question: faq.question,
          answer: faq.answer,
          category: categoryId,
          isActive: faq.isActive !== false,
        },
      },
      { upsert: true, new: true }
    );
  }

  console.log(
    `Seeded ${categories.length} categories and ${faqs.length} FAQs.`
  );
  await mongoose.connection.close();
};

seedFaqs().catch(async (error) => {
  console.error("Failed to seed FAQs:", error);
  await mongoose.connection.close();
  process.exit(1);
});
