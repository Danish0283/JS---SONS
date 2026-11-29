import { Prisma, PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import "dotenv/config";

const prisma = new PrismaClient();
const sampleItems: Prisma.ItemCreateInput[] = [
  { name: "RO Water Purifier", sku: "RO-PURIFIER", type: "PRODUCT", category: "Water purifier", brand: "JS & Sons", price: 12500, description: "Domestic RO water purifier", warrantyMonths: 12 },
  { name: "RO Membrane", sku: "RO-MEMBRANE", type: "PART", category: "Filter", brand: "JS & Sons", price: 2400, description: "Replacement RO membrane", warrantyMonths: 12 },
  { name: "Sediment Filter", sku: "FILTER-SEDIMENT", type: "PART", category: "Filter", brand: "JS & Sons", price: 350, description: "Sediment pre-filter cartridge", warrantyMonths: 3 },
  { name: "Carbon Filter", sku: "FILTER-CARBON", type: "PART", category: "Filter", brand: "JS & Sons", price: 450, description: "Activated carbon filter cartridge", warrantyMonths: 3 },
  { name: "UV Lamp", sku: "UV-LAMP", type: "PART", category: "UV", brand: "JS & Sons", price: 900, description: "UV sterilizer lamp", warrantyMonths: 6 },
  { name: "Booster Pump", sku: "RO-PUMP", type: "PART", category: "Pump", brand: "JS & Sons", price: 1800, description: "RO booster pump", warrantyMonths: 6 },
  { name: "Storage Tank", sku: "RO-TANK", type: "ACCESSORY", category: "Accessory", brand: "JS & Sons", price: 1500, description: "RO water storage tank", warrantyMonths: 6 },
  { name: "Faucet", sku: "RO-FAUCET", type: "ACCESSORY", category: "Accessory", brand: "JS & Sons", price: 250, description: "Purifier dispensing faucet", warrantyMonths: 3 },
];

async function seed() {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) throw new Error("Set ADMIN_USERNAME and ADMIN_PASSWORD before seeding.");
  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.admin.upsert({
    where: { username },
    update: { passwordHash, active: true },
    create: { username, passwordHash },
  });
  for (const item of sampleItems) {
    await prisma.item.upsert({ where: { sku: item.sku }, update: item, create: item });
  }
  console.log(`Seeded admin "${username}" and ${sampleItems.length} catalog items.`);
}

seed().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
