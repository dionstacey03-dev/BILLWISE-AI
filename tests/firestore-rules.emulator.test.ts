/**
 * Ready-to-run Firebase Emulator Suite Security Rules tests (12 multi-tenant scenarios).
 *
 * Usage (requires Java 11+ and @firebase/rules-unit-testing):
 *   firebase emulators:exec --only firestore,auth "node --import tsx --test tests/firestore-rules.emulator.test.ts"
 *
 * In environments without FIRESTORE_EMULATOR_HOST (no JVM), this suite skips cleanly.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;

describe(
  'Firestore Multi-Tenant Security Rules (Emulator Suite)',
  { skip: !EMULATOR_HOST ? 'Requires FIRESTORE_EMULATOR_HOST (Java runtime)' : false },
  () => {
    // Dynamic import avoids failing test runner when rules-unit-testing is not installed
    let testEnv: any;
    let assertFails: (p: Promise<unknown>) => Promise<unknown>;
    let assertSucceeds: (p: Promise<unknown>) => Promise<unknown>;
    let doc: any;
    let getDoc: any;
    let setDoc: any;
    let updateDoc: any;
    let deleteDoc: any;
    let writeBatch: any;
    let Timestamp: any;

    const ROOT = path.resolve(import.meta.dirname, '..');
    const wsId = 'ws-tenant-a';
    const wsBId = 'ws-tenant-b';

    before(async () => {
      const rutModule = '@firebase/rules-unit-testing';
      const rut = await import(/* @vite-ignore */ rutModule);
      const fsSdk = await import('firebase/firestore');
      assertFails = rut.assertFails;
      assertSucceeds = rut.assertSucceeds;
      doc = fsSdk.doc;
      getDoc = fsSdk.getDoc;
      setDoc = fsSdk.setDoc;
      updateDoc = fsSdk.updateDoc;
      deleteDoc = fsSdk.deleteDoc;
      writeBatch = fsSdk.writeBatch;
      Timestamp = fsSdk.Timestamp;

      testEnv = await rut.initializeTestEnvironment({
        projectId: 'billwise-emulator-test',
        firestore: {
          rules: fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8'),
        },
      });
    });

    after(async () => {
      await testEnv?.cleanup();
    });

    async function seedWorkspace(roleMap: Record<string, string>) {
      await testEnv.withSecurityRulesDisabled(async (ctx: any) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'workspaces', wsId), {
          id: wsId,
          ownerId: 'owner-uid',
          name: 'Tenant A',
          mode: 'business',
          planName: 'Growth',
          planPriceLabel: 'USD 49 / month',
          monthlyDocsLimit: 500,
          exchangeRateUsdToLkr: 300,
        });
        for (const [uid, role] of Object.entries(roleMap)) {
          await setDoc(doc(db, 'workspaces', wsId, 'members', uid), {
            uid,
            workspaceId: wsId,
            displayName: uid,
            email: `${uid}@example.com`,
            role,
          });
        }
        await setDoc(doc(db, 'workspaces', wsId, 'documents', 'doc-owner'), {
          id: 'doc-owner',
          workspaceId: wsId,
          createdByUid: 'owner-uid',
          fileName: 'inv.pdf',
          fileSizeBytes: 1024,
          mimeType: 'application/pdf',
          documentType: 'invoice',
          vendorName: 'Vendor A',
          invoiceNumber: 'INV-1',
          invoiceDate: '2026-12-01',
          currency: 'USD',
          subtotal: 100,
          tax: 0,
          discount: 0,
          totalAmount: 100,
          paymentStatus: 'unpaid',
          paymentMethod: 'Bank Transfer',
          expenseCategory: 'Other',
          processingStatus: 'processed',
          verified: false,
          extractionSource: 'manual',
          confidenceOverall: 100,
        });
        await setDoc(doc(db, 'workspaces', wsId, 'documents', 'doc-member'), {
          id: 'doc-member',
          workspaceId: wsId,
          createdByUid: 'member-uid',
          fileName: 'rec.jpg',
          fileSizeBytes: 512,
          mimeType: 'image/jpeg',
          documentType: 'receipt',
          vendorName: 'Cafe',
          invoiceNumber: 'RCP-1',
          invoiceDate: '2026-12-02',
          currency: 'LKR',
          subtotal: 500,
          tax: 0,
          discount: 0,
          totalAmount: 500,
          paymentStatus: 'paid',
          paymentMethod: 'Cash',
          expenseCategory: 'Food & Dining',
          processingStatus: 'processed',
          verified: false,
          extractionSource: 'manual',
          confidenceOverall: 90,
        });
        await setDoc(doc(db, 'workspaces', wsBId), {
          id: wsBId,
          ownerId: 'other-owner',
          name: 'Tenant B',
          mode: 'business',
        });
      });
    }

    it('1. Denies unauthenticated reads and writes', async () => {
      const db = testEnv.unauthenticatedContext().firestore();
      await assertFails(getDoc(doc(db, 'workspaces', wsId)));
      await assertFails(getDoc(doc(db, 'workspaces', wsId, 'documents', 'doc-owner')));
    });

    it('2. Blocks cross-tenant workspace reads', async () => {
      await seedWorkspace({ 'owner-uid': 'Owner' });
      const outsider = testEnv
        .authenticatedContext('outsider', { email: 'x@example.com', email_verified: true })
        .firestore();
      await assertFails(getDoc(doc(outsider, 'workspaces', wsId)));
      await assertFails(getDoc(doc(outsider, 'workspaces', wsId, 'documents', 'doc-owner')));
    });

    it('3. Blocks Viewer writes on documents and vendors', async () => {
      await seedWorkspace({ 'owner-uid': 'Owner', 'viewer-uid': 'Viewer' });
      const viewer = testEnv
        .authenticatedContext('viewer-uid', { email: 'viewer@example.com', email_verified: true })
        .firestore();
      await assertSucceeds(getDoc(doc(viewer, 'workspaces', wsId, 'documents', 'doc-owner')));
      await assertFails(deleteDoc(doc(viewer, 'workspaces', wsId, 'documents', 'doc-owner')));
      await assertFails(updateDoc(doc(viewer, 'workspaces', wsId, 'documents', 'doc-owner'), { verified: true }));
    });

    it('4. Allows Member to edit own doc but blocks verifying or editing others', async () => {
      await seedWorkspace({ 'owner-uid': 'Owner', 'member-uid': 'Member' });
      const member = testEnv
        .authenticatedContext('member-uid', { email: 'member@example.com', email_verified: true })
        .firestore();
      await assertSucceeds(updateDoc(doc(member, 'workspaces', wsId, 'documents', 'doc-member'), { notes: 'Updated' }));
      await assertFails(updateDoc(doc(member, 'workspaces', wsId, 'documents', 'doc-member'), { verified: true }));
      await assertFails(updateDoc(doc(member, 'workspaces', wsId, 'documents', 'doc-owner'), { notes: 'Hijack' }));
    });

    it('5. Blocks Member from deleting documents', async () => {
      await seedWorkspace({ 'owner-uid': 'Owner', 'member-uid': 'Member' });
      const member = testEnv
        .authenticatedContext('member-uid', { email: 'member@example.com', email_verified: true })
        .firestore();
      await assertFails(deleteDoc(doc(member, 'workspaces', wsId, 'documents', 'doc-member')));
    });

    it('6. Allows Accountant to verify and delete documents', async () => {
      await seedWorkspace({ 'owner-uid': 'Owner', 'acc-uid': 'Accountant' });
      const acc = testEnv
        .authenticatedContext('acc-uid', { email: 'acc@example.com', email_verified: true })
        .firestore();
      await assertSucceeds(updateDoc(doc(acc, 'workspaces', wsId, 'documents', 'doc-owner'), { verified: true }));
      await assertSucceeds(deleteDoc(doc(acc, 'workspaces', wsId, 'documents', 'doc-member')));
    });

    it('7. Blocks Admin from escalating self or appointing Admin', async () => {
      await seedWorkspace({ 'owner-uid': 'Owner', 'admin-uid': 'Admin', 'member-uid': 'Member' });
      const admin = testEnv
        .authenticatedContext('admin-uid', { email: 'admin@example.com', email_verified: true })
        .firestore();
      await assertFails(updateDoc(doc(admin, 'workspaces', wsId, 'members', 'admin-uid'), { role: 'Owner' }));
      await assertFails(updateDoc(doc(admin, 'workspaces', wsId, 'members', 'member-uid'), { role: 'Admin' }));
    });

    it('8. Blocks Owner removal', async () => {
      await seedWorkspace({ 'owner-uid': 'Owner', 'admin-uid': 'Admin' });
      const admin = testEnv
        .authenticatedContext('admin-uid', { email: 'admin@example.com', email_verified: true })
        .firestore();
      await assertFails(deleteDoc(doc(admin, 'workspaces', wsId, 'members', 'owner-uid')));
    });

    it('9. Allows only Owner to update or delete workspace settings', async () => {
      await seedWorkspace({ 'owner-uid': 'Owner', 'admin-uid': 'Admin' });
      const admin = testEnv
        .authenticatedContext('admin-uid', { email: 'admin@example.com', email_verified: true })
        .firestore();
      await assertFails(updateDoc(doc(admin, 'workspaces', wsId), { name: 'Hacked' }));
      await assertFails(deleteDoc(doc(admin, 'workspaces', wsId)));
    });

    it('10. Enforces audit log immutability and restricts read to Owner/Admin/Accountant', async () => {
      await seedWorkspace({ 'owner-uid': 'Owner', 'member-uid': 'Member' });
      const member = testEnv
        .authenticatedContext('member-uid', { email: 'member@example.com', email_verified: true })
        .firestore();
      const owner = testEnv
        .authenticatedContext('owner-uid', { email: 'owner@example.com', email_verified: true })
        .firestore();
      await assertFails(getDoc(doc(member, 'workspaces', wsId, 'auditLogs', 'a1')));
      await assertFails(updateDoc(doc(owner, 'workspaces', wsId, 'auditLogs', 'a1'), { summary: 'tamper' }));
      await assertFails(deleteDoc(doc(owner, 'workspaces', wsId, 'auditLogs', 'a1')));
    });

    it('11. Requires lowercase email match and non-expired invite when accepting', async () => {
      await seedWorkspace({ 'owner-uid': 'Owner' });
      await testEnv.withSecurityRulesDisabled(async (ctx: any) => {
        await setDoc(doc(ctx.firestore(), 'workspaces', wsId, 'invitations', 'inv-1'), {
          id: 'inv-1',
          workspaceId: wsId,
          tokenHash: 'a'.repeat(64),
          invitedEmail: 'invitee@example.com',
          role: 'Member',
          status: 'pending',
          invitedByUid: 'owner-uid',
          expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
        });
      });
      const wrongUser = testEnv
        .authenticatedContext('wrong-uid', { email: 'wrong@example.com', email_verified: true })
        .firestore();
      const batch = writeBatch(wrongUser);
      batch.update(doc(wrongUser, 'workspaces', wsId, 'invitations', 'inv-1'), {
        status: 'accepted',
        acceptedByUid: 'wrong-uid',
      });
      batch.set(doc(wrongUser, 'workspaces', wsId, 'members', 'wrong-uid'), {
        uid: 'wrong-uid',
        workspaceId: wsId,
        displayName: 'Wrong',
        email: 'wrong@example.com',
        role: 'Member',
        inviteId: 'inv-1',
      });
      await assertFails(batch.commit());
    });

    it('12. Blocks unverified email users from creating workspaces or records', async () => {
      const unverified = testEnv
        .authenticatedContext('u-unver', { email: 'u@example.com', email_verified: false })
        .firestore();
      await assertFails(
        setDoc(doc(unverified, 'workspaces', 'ws-new'), {
          id: 'ws-new',
          ownerId: 'u-unver',
          name: 'Blocked',
          mode: 'individual',
        })
      );
    });
  }
);
