import "../src/lib/load-env";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pool } from "../src/lib/db";

const sql = readFileSync(path.join(process.cwd(), "db/schema.sql"), "utf8");
await pool().query(sql);
console.log("Schema applied.");
await pool().end();
