import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const RULES_FILE = fs.existsSync('firestore.rules') ? 'firestore.rules' : 'DRAFT_firestore.rules';
const rulesSource = fs.readFileSync(RULES_FILE, 'utf8');

test('Security Rules TDD: Eight Pillars & Dirty Dozen structural assertions', () => {
  // Pillar 0: rules_version 2 & default deny safety net
  assert.match(rulesSource, /rules_version\s*=\s*'2'/);
  assert.match(rulesSource, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  // Dirty Dozen #1 & #2: Verified auth & email spoofing guard
  assert.match(rulesSource, /request\.auth\s*!=\s*null/);
  assert.match(rulesSource, /request\.auth\.token\.email_verified\s*==\s*true/);

  // Dirty Dozen #3 & #4: Prevent self-assigned or mutated admin roles
  assert.match(rulesSource, /incoming\(\)\.role in \['donor', 'receiver', 'biogas-operator'\]/);
  assert.match(rulesSource, /incoming\(\)\.role == existing\(\)\.role/);

  // Dirty Dozen #5: PII isolation in private subcollection
  assert.match(rulesSource, /match \/private\/\{infoId\}/);

  // Dirty Dozen #6 & #7: Strict hasAll/hasOnly and checklistVerified == true
  assert.match(rulesSource, /keys\(\)\.hasOnly\(/);
  assert.match(rulesSource, /data\.checklistVerified == true/);

  // Dirty Dozen #8: Path variable hardening
  assert.match(rulesSource, /function isValidId\(id\)/);

  // Dirty Dozen #9 & #10: Server timestamps & immutable ownerUid
  assert.match(rulesSource, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesSource, /incoming\(\)\.ownerUid == existing\(\)\.ownerUid/);

  // Dirty Dozen #11: Terminal state locking
  assert.match(rulesSource, /existing\(\)\.status != 'Delivered'/);
  assert.match(rulesSource, /existing\(\)\.status != 'Biogas Verified'/);

  // Dirty Dozen #12: Immutable auditLogs
  assert.match(rulesSource, /match \/auditLogs\/\{logId\}[\s\S]*allow update, delete: if false;/);

  // Zero temperature fields anywhere in rules
  assert.equal(/temp|thermometer|celsius|fahrenheit/i.test(rulesSource), false);
});
