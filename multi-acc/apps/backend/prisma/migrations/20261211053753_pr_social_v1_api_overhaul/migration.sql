-- CreateTable
CREATE TABLE "AccountActionLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT,
    "username" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetUrl" TEXT,
    "reward" REAL NOT NULL DEFAULT 0,
    "outcome" TEXT NOT NULL,
    "reportStatus" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AccountActionLog_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SystemSetting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Account" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "username" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'instagram',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "remoteId" INTEGER,
    "remoteStatus" TEXT NOT NULL DEFAULT 'unlinked',
    "checkStatus" TEXT NOT NULL DEFAULT 'none',
    "checkReason" TEXT,
    "confirmState" TEXT NOT NULL DEFAULT 'none',
    "confirmHow" TEXT,
    "confirmPostUrl" TEXT,
    "confirmUntil" DATETIME,
    "sessionStatus" TEXT NOT NULL DEFAULT 'not_logged_in',
    "cooldownUntil" DATETIME,
    "cooldownReason" TEXT,
    "followers" INTEGER,
    "posts" INTEGER,
    "tasksCompleted" INTEGER NOT NULL DEFAULT 0,
    "lastTaskAt" DATETIME,
    "serverLimitsJson" TEXT,
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Account" ("createdAt", "id", "metadata", "platform", "status", "updatedAt", "username", "verified") SELECT "createdAt", "id", "metadata", "platform", "status", "updatedAt", "username", "verified" FROM "Account";
DROP TABLE "Account";
ALTER TABLE "new_Account" RENAME TO "Account";
CREATE UNIQUE INDEX "Account_username_key" ON "Account"("username");
CREATE INDEX "Account_status_idx" ON "Account"("status");
CREATE INDEX "Account_platform_idx" ON "Account"("platform");
CREATE INDEX "Account_remoteStatus_idx" ON "Account"("remoteStatus");
CREATE INDEX "Account_sessionStatus_idx" ON "Account"("sessionStatus");
CREATE TABLE "new_Service" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "remoteServiceId" INTEGER,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'instagram',
    "action" TEXT NOT NULL DEFAULT 'follow',
    "reward" REAL NOT NULL DEFAULT 0,
    "available" INTEGER NOT NULL DEFAULT 0,
    "delaySeconds" INTEGER NOT NULL DEFAULT 5,
    "description" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Service" ("createdAt", "description", "enabled", "id", "metadata", "name", "slug", "updatedAt") SELECT "createdAt", "description", "enabled", "id", "metadata", "name", "slug", "updatedAt" FROM "Service";
DROP TABLE "Service";
ALTER TABLE "new_Service" RENAME TO "Service";
CREATE UNIQUE INDEX "Service_remoteServiceId_key" ON "Service"("remoteServiceId");
CREATE UNIQUE INDEX "Service_name_key" ON "Service"("name");
CREATE UNIQUE INDEX "Service_slug_key" ON "Service"("slug");
CREATE INDEX "Service_platform_action_idx" ON "Service"("platform", "action");
CREATE TABLE "new_Task" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "serviceId" TEXT,
    "accountId" TEXT,
    "externalOrderId" INTEGER,
    "platform" TEXT NOT NULL DEFAULT 'instagram',
    "action" TEXT NOT NULL DEFAULT 'follow',
    "targetUrl" TEXT,
    "assignedAccount" TEXT,
    "reward" REAL NOT NULL DEFAULT 0,
    "expiresAt" DATETIME,
    "reportStatus" TEXT NOT NULL DEFAULT 'pending',
    "sourceMode" TEXT NOT NULL DEFAULT 'batch',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "payload" TEXT NOT NULL,
    "result" TEXT,
    "errorMsg" TEXT,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "maxRetries" INTEGER NOT NULL DEFAULT 2,
    "scheduledAt" DATETIME,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Task_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Task_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Task" ("accountId", "completedAt", "createdAt", "errorMsg", "id", "maxRetries", "payload", "priority", "result", "retryCount", "scheduledAt", "serviceId", "startedAt", "status", "updatedAt") SELECT "accountId", "completedAt", "createdAt", "errorMsg", "id", "maxRetries", "payload", "priority", "result", "retryCount", "scheduledAt", "serviceId", "startedAt", "status", "updatedAt" FROM "Task";
DROP TABLE "Task";
ALTER TABLE "new_Task" RENAME TO "Task";
CREATE INDEX "Task_status_idx" ON "Task"("status");
CREATE INDEX "Task_priority_idx" ON "Task"("priority");
CREATE INDEX "Task_accountId_idx" ON "Task"("accountId");
CREATE INDEX "Task_serviceId_idx" ON "Task"("serviceId");
CREATE INDEX "Task_externalOrderId_idx" ON "Task"("externalOrderId");
CREATE INDEX "Task_reportStatus_idx" ON "Task"("reportStatus");
CREATE INDEX "Task_assignedAccount_idx" ON "Task"("assignedAccount");
CREATE INDEX "Task_createdAt_idx" ON "Task"("createdAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "AccountActionLog_username_action_createdAt_idx" ON "AccountActionLog"("username", "action", "createdAt");

-- CreateIndex
CREATE INDEX "AccountActionLog_createdAt_idx" ON "AccountActionLog"("createdAt");
