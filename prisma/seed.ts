import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  ApplicationStatus,
  CodingLanguage,
  CompanyMemberRole,
  InterviewType,
  JobStatus,
  PrismaClient,
  SubscriptionPlan,
  SubscriptionStatus,
  UserRole,
} from "@prisma/client";

const databaseUrl = process.env.DATABASE_URL;
const recruiterEmail = process.env.DEMO_RECRUITER_EMAIL || "recruiter@hireflow.demo";
const candidateEmail = process.env.DEMO_CANDIDATE_EMAIL || "candidate@hireflow.demo";
const recruiterPassword = process.env.DEMO_RECRUITER_PASSWORD;
const candidatePassword = process.env.DEMO_CANDIDATE_PASSWORD;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to seed the database");
}

function requireDemoPassword(name: string, value: string | undefined): string {
  if (!value || value.length < 12 || !/[A-Z]/.test(value) || !/[a-z]/.test(value) || !/\d/.test(value)) {
    throw new Error(
      `${name} must be at least 12 characters and contain uppercase, lowercase, and numeric characters`
    );
  }
  return value;
}

const adapter = new PrismaPg({ connectionString: databaseUrl });
const prisma = new PrismaClient({ adapter });

async function main() {
  const [recruiterPasswordHash, candidatePasswordHash] = await Promise.all([
    bcrypt.hash(requireDemoPassword("DEMO_RECRUITER_PASSWORD", recruiterPassword), 12),
    bcrypt.hash(requireDemoPassword("DEMO_CANDIDATE_PASSWORD", candidatePassword), 12),
  ]);

  const recruiter = await prisma.user.upsert({
    where: { email: recruiterEmail },
    update: {
      name: "Riley Recruiter",
      passwordHash: recruiterPasswordHash,
      role: UserRole.RECRUITER,
      emailVerified: true,
    },
    create: {
      email: recruiterEmail,
      name: "Riley Recruiter",
      passwordHash: recruiterPasswordHash,
      role: UserRole.RECRUITER,
      emailVerified: true,
    },
  });

  const candidate = await prisma.user.upsert({
    where: { email: candidateEmail },
    update: {
      name: "Casey Candidate",
      passwordHash: candidatePasswordHash,
      role: UserRole.CANDIDATE,
      emailVerified: true,
    },
    create: {
      email: candidateEmail,
      name: "Casey Candidate",
      passwordHash: candidatePasswordHash,
      role: UserRole.CANDIDATE,
      emailVerified: true,
    },
  });

  const company = await prisma.company.upsert({
    where: { slug: "acme-labs-demo" },
    update: {
      name: "Acme Labs",
      description: "A demo product engineering company for exploring HireFlow.",
      website: "https://example.com",
      ownerId: recruiter.id,
      verified: true,
    },
    create: {
      name: "Acme Labs",
      slug: "acme-labs-demo",
      description: "A demo product engineering company for exploring HireFlow.",
      website: "https://example.com",
      ownerId: recruiter.id,
      verified: true,
    },
  });

  await prisma.companyMember.upsert({
    where: {
      companyId_userId: { companyId: company.id, userId: recruiter.id },
    },
    update: { role: CompanyMemberRole.OWNER },
    create: {
      companyId: company.id,
      userId: recruiter.id,
      role: CompanyMemberRole.OWNER,
    },
  });

  await prisma.subscription.upsert({
    where: { companyId: company.id },
    update: {
      plan: SubscriptionPlan.PRO,
      status: SubscriptionStatus.ACTIVE,
    },
    create: {
      companyId: company.id,
      plan: SubscriptionPlan.PRO,
      status: SubscriptionStatus.ACTIVE,
    },
  });

  const profile = await prisma.candidateProfile.upsert({
    where: { userId: candidate.id },
    update: {
      bio: "Full-stack engineer focused on TypeScript, React, Node.js, and PostgreSQL.",
      location: "Austin, TX",
      remoteOnly: true,
      expectedSalary: "$145,000",
      noticePeriod: "2 weeks",
    },
    create: {
      userId: candidate.id,
      bio: "Full-stack engineer focused on TypeScript, React, Node.js, and PostgreSQL.",
      location: "Austin, TX",
      remoteOnly: true,
      expectedSalary: "$145,000",
      noticePeriod: "2 weeks",
    },
  });

  // Restore the curated demo profile whenever the service is redeployed.
  await prisma.$transaction([
    prisma.education.deleteMany({ where: { profileId: profile.id } }),
    prisma.experience.deleteMany({ where: { profileId: profile.id } }),
    prisma.project.deleteMany({ where: { profileId: profile.id } }),
    prisma.certification.deleteMany({ where: { profileId: profile.id } }),
    prisma.candidateSkill.deleteMany({ where: { profileId: profile.id } }),
  ]);

  await prisma.education.create({
    data: {
      profileId: profile.id,
      institution: "State University",
      degree: "B.S. Computer Science",
      fieldOfStudy: "Computer Science",
      startDate: new Date("2016-08-15"),
      endDate: new Date("2020-05-15"),
    },
  });

  await prisma.experience.create({
    data: {
      profileId: profile.id,
      company: "Northstar Software",
      title: "Full-Stack Engineer",
      description: "Built customer-facing React applications and Node.js APIs.",
      location: "Remote",
      startDate: new Date("2020-06-01"),
      current: true,
    },
  });

  const skillNames = ["typescript", "react", "node.js", "postgresql"];
  const skills = await Promise.all(
    skillNames.map((name) =>
      prisma.skill.upsert({
        where: { name },
        update: {},
        create: { name },
      })
    )
  );

  await prisma.candidateSkill.createMany({
    data: skills.map((skill, index) => ({
      profileId: profile.id,
      skillId: skill.id,
      proficiency: index < 3 ? 5 : 4,
      yearsExperience: index < 3 ? 5 : 4,
    })),
  });

  let job = await prisma.job.findFirst({
    where: { companyId: company.id, title: "Senior Full-Stack Engineer" },
  });

  const jobData = {
    description:
      "Build reliable TypeScript services and polished React experiences for a growing product team.",
    experience: "4+ years",
    salary: "$135,000–$165,000",
    location: "Remote — United States",
    remote: true,
    benefits: "Medical, dental, flexible PTO, learning budget, and home-office stipend.",
    openings: 2,
    status: JobStatus.OPEN,
    postedById: recruiter.id,
  };

  if (job) {
    job = await prisma.job.update({ where: { id: job.id }, data: jobData });
  } else {
    job = await prisma.job.create({
      data: {
        ...jobData,
        title: "Senior Full-Stack Engineer",
        companyId: company.id,
      },
    });
  }

  await prisma.jobSkill.deleteMany({ where: { jobId: job.id } });
  await prisma.jobSkill.createMany({
    data: skills.map((skill) => ({ jobId: job.id, skillId: skill.id })),
  });

  const application = await prisma.application.upsert({
    where: {
      jobId_candidateId: { jobId: job.id, candidateId: candidate.id },
    },
    update: {
      status: ApplicationStatus.SCREENING,
      coverLetter: "I enjoy building end-to-end TypeScript products and would love to meet the team.",
      aiMatchScore: 91,
      aiNotes: "Demo profile matches all required skills with five years of relevant experience.",
    },
    create: {
      jobId: job.id,
      candidateId: candidate.id,
      status: ApplicationStatus.SCREENING,
      coverLetter: "I enjoy building end-to-end TypeScript products and would love to meet the team.",
      aiMatchScore: 91,
      aiNotes: "Demo profile matches all required skills with five years of relevant experience.",
    },
  });

  const existingInterview = await prisma.interview.findFirst({
    where: { applicationId: application.id },
  });
  if (!existingInterview) {
    await prisma.interview.create({
      data: {
        applicationId: application.id,
        scheduledAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
        durationMinutes: 45,
        type: InterviewType.VIDEO,
        notes: "Introductory conversation with the engineering team.",
        createdById: recruiter.id,
      },
    });
  }

  const existingTest = await prisma.codingTest.findFirst({
    where: { jobId: job.id, title: "TypeScript fundamentals" },
  });
  if (!existingTest) {
    await prisma.codingTest.create({
      data: {
        jobId: job.id,
        title: "TypeScript fundamentals",
        description: "Return the sum of all numbers in the supplied array.",
        language: CodingLanguage.JAVASCRIPT,
        timeLimitMinutes: 20,
        starterCode: "function solution(numbers) {\n  // Your code here\n}",
        testCases: JSON.stringify([
          { input: "[1,2,3]", expectedOutput: "6" },
          { input: "[-4,10,2]", expectedOutput: "8" },
        ]),
        createdById: recruiter.id,
      },
    });
  }

  console.log(
    JSON.stringify(
      {
        seeded: true,
        recruiter: recruiterEmail,
        candidate: candidateEmail,
        company: company.slug,
        job: job.id,
      },
      null,
      2
    )
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
