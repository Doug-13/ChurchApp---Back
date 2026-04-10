import * as admin from "firebase-admin";
import * as fs from "fs";
import * as path from "path";

export function initFirebaseAdmin() {
  if (admin.apps.length) return;

  const p = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (!p) {
    throw new Error("Env FIREBASE_SERVICE_ACCOUNT_PATH ausente.");
  }

  const fullPath = path.isAbsolute(p) ? p : path.resolve(process.cwd(), p);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Service account JSON não encontrado em: ${fullPath}`);
  }

  const json = JSON.parse(fs.readFileSync(fullPath, "utf8"));

  admin.initializeApp({
    credential: admin.credential.cert(json),
  });
}

export { admin };
