import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  Firestore,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    // Fallback if Firestore was already initialized (e.g. Vite HMR) or IndexedDB is unavailable
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const BOOTSTRAP_ADMIN_EMAIL = 'toanle.tq2@gmail.com';
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  code?: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

function extractRawErrorText(error: unknown): { code: string; message: string } {
  let code = '';
  let message = '';

  if (typeof error === 'object' && error !== null) {
    if ('code' in error && typeof (error as { code?: unknown }).code === 'string') {
      code = (error as { code: string }).code;
    }
    if ('message' in error && typeof (error as { message?: unknown }).message === 'string') {
      message = (error as { message: string }).message;
    }
  } else if (typeof error === 'string') {
    message = error;
  }

  // Unwrap JSON-encoded FirestoreErrorInfo produced by handleFirestoreError
  if (message.startsWith('{')) {
    try {
      const parsed = JSON.parse(message) as Partial<FirestoreErrorInfo>;
      if (typeof parsed.code === 'string' && !code) {
        code = parsed.code;
      }
      if (typeof parsed.error === 'string') {
        message = parsed.error;
      }
    } catch {
      // Keep original message
    }
  }

  return { code: code.toLowerCase(), message };
}

/**
 * Returns true if the Firestore error indicates daily free-tier read/write quota exhaustion.
 */
export function isFirestoreQuotaError(error: unknown): boolean {
  const { code, message } = extractRawErrorText(error);
  const lower = message.toLowerCase();
  return (
    code === 'resource-exhausted' ||
    code.includes('resource-exhausted') ||
    lower.includes('quota exceeded') ||
    lower.includes('resource-exhausted') ||
    lower.includes('resource_exhausted')
  );
}

/**
 * Returns true if the Firestore error indicates offline / transient network unavailability.
 */
export function isFirestoreOfflineError(error: unknown): boolean {
  const { code, message } = extractRawErrorText(error);
  const lower = message.toLowerCase();
  return (
    code === 'unavailable' ||
    lower.includes('client is offline') ||
    lower.includes('failed to get document because the client is offline') ||
    lower.includes('network error') ||
    lower.includes('could not reach cloud firestore backend')
  );
}

/**
 * Convert raw Firestore or wrapped JSON errors into concise Vietnamese messages for UI display.
 */
export function formatFirestoreErrorMessage(
  error: unknown,
  fallback = 'Không thể thực hiện thao tác. Vui lòng thử lại.'
): string {
  if (isFirestoreQuotaError(error)) {
    return 'Cơ sở dữ liệu tạm đạt giới hạn lượt miễn phí hôm nay. Bạn vẫn có thể tra cứu dữ liệu đã lưu, nhưng thao tác lưu/đồng bộ mới sẽ hoạt động lại khi hạn mức làm mới.';
  }
  if (isFirestoreOfflineError(error)) {
    return 'Thiết bị đang ngoại tuyến hoặc mất kết nối máy chủ. Vui lòng kiểm tra mạng và thử lại.';
  }
  const { code, message } = extractRawErrorText(error);
  const lower = message.toLowerCase();
  if (code === 'permission-denied' || lower.includes('permission') || lower.includes('insufficient')) {
    return 'Bạn không có quyền thực hiện thao tác này hoặc phiên quản trị đã hết hạn.';
  }
  return message || fallback;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errorCode =
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : undefined;

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    code: errorCode,
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
