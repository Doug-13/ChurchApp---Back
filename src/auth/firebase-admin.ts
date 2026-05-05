import * as admin from "firebase-admin";
import * as fs from "fs";
import * as path from "path";

export function initFirebaseAdmin() {
  if (admin.apps.length) return;

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const filePathEnv = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;

  let serviceAccount: any = null;

  // 1) Tenta carregar via arquivo
  if (filePathEnv) {
    const resolved = path.isAbsolute(filePathEnv)
      ? filePathEnv
      : path.resolve(process.cwd(), filePathEnv);

    if (fs.existsSync(resolved)) {
      serviceAccount = JSON.parse(fs.readFileSync(resolved, "utf8"));
    }
  }

  // 2) Fallback: JSON direto na env var
  if (!serviceAccount && raw) {
    serviceAccount = JSON.parse(raw);
  }

  if (!serviceAccount) {
    throw new Error("Firebase: nenhuma credencial encontrada (PATH ou JSON)");
  }

  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
}

export { admin };
