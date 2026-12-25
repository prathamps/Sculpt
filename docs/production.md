# Production Deployment Guide for Sculpt

This guide covers the complete deployment process for the Sculpt application, a collaborative image annotation platform built with Next.js, Express.js, PostgreSQL, and Redis.

## 🚨 Quick Fix for Railway Deployment Error

If you're getting this error during Railway deployment:

```
ERR_PNPM_NO_LOCKFILE  Cannot install with "frozen-lockfile" because pnpm-lock.yaml is absent
```

**Immediate Solution:**

```bash
# Copy the lockfile to the API directory
cp pnpm-lock.yaml apps/api/
cp pnpm-workspace.yaml apps/api/

# Then redeploy
cd apps/api
railway up
```

**Better Solution:** Deploy from the root directory using the Dockerfile approach (see section 3.2 Option B).

## Table of Contents

1. [Overview](#overview)
2. [Architecture Summary](#architecture-summary)
3. [Prerequisites](#prerequisites)
4. [Deployment Strategy](#deployment-strategy)
5. [Step-by-Step Deployment](#step-by-step-deployment)
6. [Environment Configuration](#environment-configuration)
7. [Post-Deployment](#post-deployment)
8. [Monitoring & Maintenance](#monitoring--maintenance)
9. [Troubleshooting](#troubleshooting)

## Overview

Sculpt is a full-stack web application with the following components:

- **Frontend**: Next.js 15 with React 19, TypeScript, and Tailwind CSS
- **Backend**: Express.js API with TypeScript, Socket.IO for real-time features
- **Database**: PostgreSQL with Prisma ORM
- **Cache/Session**: Redis
- **Authentication**: JWT with httpOnly cookies
- **File Storage**: Local file system (can be upgraded to cloud storage)

## Architecture Summary

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│   Frontend      │    │   Backend       │    │   Database      │
│   (Next.js)     │◄──►│   (Express.js)  │◄──►│   (PostgreSQL)  │
│   Vercel        │    │   Railway       │    │   Supabase      │
└─────────────────┘    └─────────────────┘    └─────────────────┘
         │                       │
         │                       │
         ▼                       ▼
┌─────────────────┐    ┌─────────────────┐
│   CDN/Assets    │    │   Redis Cache   │
│   Vercel Edge   │    │   Redis Cloud   │
└─────────────────┘    └─────────────────┘
```

## Prerequisites

Before starting deployment, ensure you have:

- [Git](https://git-scm.com/) installed
- [Node.js](https://nodejs.org/) 18+ installed
- [pnpm](https://pnpm.io/) package manager
- [Docker](https://www.docker.com/) (optional, for local testing)
- Accounts on the following platforms:
  - [Vercel](https://vercel.com/) (Frontend hosting)
  - [Railway](https://railway.app/) (Backend hosting)
  - [Supabase](https://supabase.com/) (Database)
  - [Redis Cloud](https://redis.com/try-free/) (Redis hosting)

## Deployment Strategy

We'll use a **free-tier focused** approach:

- **Frontend**: Vercel (free tier: unlimited projects, 100GB bandwidth/month)
- **Backend**: Railway (free tier: $5 credit/month, sufficient for small apps)
- **Database**: Supabase (free tier: 500MB database, 50MB file storage)
- **Redis**: Redis Cloud (free tier: 30MB, 30 connections)
- **File Storage**: Local storage on Railway (can upgrade to cloud storage later)

## Step-by-Step Deployment

### 1. Database Setup (Supabase)

#### 1.1 Create Supabase Project

1. Go to [supabase.com](https://supabase.com) and sign up/login
2. Click "New Project"
3. Choose your organization
4. Enter project details:
   - **Name**: `sculpt-production`
   - **Database Password**: Generate a strong password
   - **Region**: Choose closest to your users
5. Click "Create new project"
6. Wait for project setup (2-3 minutes)

#### 1.2 Get Database Connection Details

1. In your project dashboard, go to **Settings** → **Database**
2. Copy the following values:
   - **Host**: `db.[project-ref].supabase.co`
   - **Database name**: `postgres`
   - **Port**: `5432`
   - **User**: `postgres`
   - **Password**: (the one you created)

#### 1.3 Update Database Schema

The `20261225010000_enable_row_level_security` migration turns on row level security, with no policies, for every table that exists in the `public` schema when it runs: the `postgres` role Prisma connects as owns the tables and is unaffected, while Supabase's `anon` and `authenticated` API roles are denied.

1. In your local project, update the database URL:

```bash
cd apps/api
```

2. Create a `.env` file with your Supabase credentials:

```env
DATABASE_URL="postgresql://postgres:[YOUR-PASSWORD]@db.[YOUR-PROJECT-REF].supabase.co:5432/postgres"
```

3. Run Prisma migrations:

```bash
npx prisma migrate deploy
npx prisma generate
```

4. Verify the database connection:

```bash
npx prisma studio
```

### 2. Redis Setup (Redis Cloud)

#### 2.1 Create Redis Database

1. Go to [Redis Cloud](https://redis.com/try-free/)
2. Sign up/login to your account
3. Click "Create Database"
4. Choose "Free" plan
5. Configure your database:
   - **Name**: `sculpt-redis`
   - **Region**: Choose closest to your backend
   - **Database**: Redis 7.0
6. Click "Create Database"
7. Wait for setup completion

#### 2.2 Get Redis Connection Details

1. In your database dashboard, go to **Configuration**
2. Copy the **Endpoint** and **Port**
3. Note your **Password**

### 3. Backend Deployment (Railway)

#### 3.1 Prepare Backend for Production

1. In `apps/api/`, create a `railway.toml` file:

```toml
[build]
builder = "nixpacks"
buildCommand = "npm install && npx prisma generate"

[deploy]
startCommand = "npm start"
healthcheckPath = "/health"
healthcheckTimeout = 300
restartPolicyType = "on_failure"
```

2. Update `package.json` scripts:

```json
{
	"scripts": {
		"dev": "ts-node-dev --respawn --transpile-only src/index.ts",
		"build": "tsc",
		"start": "node dist/index.js",
		"postinstall": "prisma generate"
	}
}
```

3. Create a production build script `build.sh`:

```bash
#!/bin/bash
npm run build
npx prisma generate
```

4. Update `tsconfig.json` for production builds:

```json
{
	"compilerOptions": {
		"outDir": "./dist",
		"rootDir": "./src",
		"target": "ES2020",
		"module": "commonjs",
		"esModuleInterop": true,
		"skipLibCheck": true,
		"forceConsistentCasingInFileNames": true
	},
	"include": ["src/**/*"],
	"exclude": ["node_modules", "dist"]
}
```

#### 3.2 Alternative: Deploy from Root Directory (Recommended)

Since your project uses a monorepo structure with pnpm workspaces, it's better to deploy from the root directory:

1. **Option A: Deploy from Root Directory**

   Create `railway.toml` in the root directory:

```toml
[build]
builder = "nixpacks"
buildCommand = "cd apps/api && npm install && npx prisma generate"

[deploy]
startCommand = "cd apps/api && npm start"
healthcheckPath = "/health"
healthcheckTimeout = 300
restartPolicyType = "on_failure"
```

2. **Option B: Use Dockerfile (More Reliable)**

   Create a `Dockerfile` in the root directory:

```dockerfile
# Use Node.js 18 Alpine for smaller image size
FROM node:18-alpine

# Install pnpm
RUN npm install -g pnpm

# Set working directory
WORKDIR /app

# Copy package files
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/

# Install dependencies with fallback
RUN pnpm install --frozen-lockfile || pnpm install

# Copy source code
COPY . .

# Generate Prisma client
RUN cd apps/api && npx prisma generate

# Build the application
RUN cd apps/api && npm run build

# Set working directory to API
WORKDIR /app/apps/api

# Expose port
EXPOSE 3001

# Start the application
CMD ["npm", "start"]
```

**Alternative Dockerfile (More Robust):**

```dockerfile
# Use Node.js 18 Alpine for smaller image size
FROM node:18-alpine

# Install pnpm and other build dependencies
RUN apk add --no-cache python3 make g++ && \
    npm install -g pnpm

# Set working directory
WORKDIR /app

# Copy package files first for better caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/

# Install dependencies with retry logic
RUN pnpm config set store-dir /app/.pnpm-store && \
    pnpm install --frozen-lockfile --prefer-offline || \
    pnpm install --prefer-offline || \
    pnpm install

# Copy source code
COPY . .

# Generate Prisma client
RUN cd apps/api && npx prisma generate

# Build the application
RUN cd apps/api && npm run build

# Clean up build dependencies
RUN apk del python3 make g++

# Set working directory to API
WORKDIR /app/apps/api

# Expose port
EXPOSE 3001

# Start the application
CMD ["npm", "start"]
```

**Simplified Dockerfile (Most Reliable):**

```dockerfile
# Use Node.js 18 Alpine for smaller image size
FROM node:18-alpine

# Install pnpm
RUN npm install -g pnpm

# Set working directory
WORKDIR /app

# Copy package files
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/

# Install dependencies without frozen lockfile for better compatibility
RUN pnpm install

# Copy source code
COPY . .

# Generate Prisma client
RUN cd apps/api && npx prisma generate

# Build the application
RUN cd apps/api && npm run build

# Set working directory to API
WORKDIR /app/apps/api

# Expose port
EXPOSE 3001

# Start the application
CMD ["npm", "start"]
```

3. **Option C: Fix pnpm Lockfile Issue**

   If you prefer to deploy from the `apps/api` directory, copy the lockfile:

```bash
# Copy lockfile to API directory
cp pnpm-lock.yaml apps/api/
cp pnpm-workspace.yaml apps/api/
```

#### 3.3 Deploy to Railway

1. Install Railway CLI:

```bash
npm install -g @railway/cli
```

2. Login to Railway:

```bash
railway login
```

3. Initialize Railway project:

```bash
# If deploying from root directory
railway init

# If deploying from apps/api directory
cd apps/api
railway init
```

4. Set environment variables:

```bash
railway variables set NODE_ENV=production
railway variables set DATABASE_URL="postgresql://postgres:[YOUR-PASSWORD]@db.[YOUR-PROJECT-REF].supabase.co:5432/postgres"
railway variables set REDIS_URL="redis://default:[YOUR-REDIS-PASSWORD]@[YOUR-REDIS-ENDPOINT]:[PORT]"
railway variables set JWT_SECRET="[GENERATE-A-SECURE-JWT-SECRET]"
railway variables set COOKIE_SECRET="[GENERATE-A-SECURE-COOKIE-SECRET]"
railway variables set PORT=3001
```

5. Deploy the backend:

```bash
# If using Dockerfile
railway up

# If using nixpacks
railway up --build
```

6. Get your Railway domain:

```bash
railway domain
```

#### 3.4 Troubleshooting Railway Deployment

**Common Issues and Solutions:**

1. **pnpm Lockfile Missing Error:**

   ```bash
   # Solution: Copy lockfile to API directory
   cp pnpm-lock.yaml apps/api/
   cp pnpm-workspace.yaml apps/api/
   ```

2. **Docker Build Fails on pnpm install:**

   ```bash
   # Solution 1: Use simplified Dockerfile (remove --frozen-lockfile)
   # Solution 2: Clear Docker cache and rebuild
   docker system prune -a
   docker build --no-cache .

   # Solution 3: Check for platform-specific issues
   docker build --platform linux/amd64 .
   ```

3. **Build Command Fails:**

   ```bash
   # Check if all dependencies are in package.json
   # Ensure build script exists
   # Verify TypeScript configuration
   ```

4. **Port Binding Issues:**

   ```bash
   # Railway automatically sets PORT environment variable
   # Use process.env.PORT in your code
   # Don't hardcode port numbers
   ```

5. **Environment Variables Not Loading:**
   ```bash
   # Check Railway dashboard for variables
   # Verify variable names match your code
   # Restart service after adding variables
   ```

**Docker-Specific Troubleshooting:**

1. **pnpm Install Fails:**

   ```bash
   # Try installing without frozen lockfile
   RUN pnpm install

   # Or use fallback approach
   RUN pnpm install --frozen-lockfile || pnpm install
   ```

2. **Platform Compatibility:**

   ```bash
   # Build for specific platform
   docker build --platform linux/amd64 .

   # Or use multi-platform build
   docker buildx build --platform linux/amd64,linux/arm64 .
   ```

3. **Memory Issues:**

   ```bash
   # Increase Docker memory limit
   docker build --memory=4g .

   # Or use buildkit with memory limit
   DOCKER_BUILDKIT=1 docker build --build-arg BUILDKIT_INLINE_CACHE=1 .
   ```

4. **Network Issues:**

   ```bash
   # Use custom DNS
   docker build --build-arg DNS=8.8.8.8 .

   # Or use host network
   docker build --network=host .
   ```

### 4. Frontend Deployment (Vercel)

#### 4.1 Prepare Frontend for Production

1. Update `apps/web/next.config.ts`:

```typescript
import type { NextConfig } from "next"

const nextConfig: NextConfig = {
	images: {
		remotePatterns: [
			{
				protocol: "https",
				hostname: "[YOUR-RAILWAY-DOMAIN]",
				pathname: "/**",
			},
		],
	},
	env: {
		NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
		NEXT_PUBLIC_SOCKET_URL: process.env.NEXT_PUBLIC_SOCKET_URL,
	},
}

export default nextConfig
```

2. Update environment variables in `apps/web/.env.local`:

```env
NEXT_PUBLIC_API_URL=https://[YOUR-RAILWAY-DOMAIN]
NEXT_PUBLIC_SOCKET_URL=https://[YOUR-RAILWAY-DOMAIN]
```

3. Update Socket.IO connection in `apps/web/src/context/SocketContext.tsx`:

```typescript
const SOCKET_URL =
	process.env.NEXT_PUBLIC_SOCKET_URL || "https://[YOUR-RAILWAY-DOMAIN]"
const API_URL =
	process.env.NEXT_PUBLIC_API_URL || "https://[YOUR-RAILWAY-DOMAIN]"
```

4. Update API calls in `apps/web/src/context/AuthContext.tsx`:

```typescript
const res = await fetch(
	`${process.env.NEXT_PUBLIC_API_URL}/api/users/profile`,
	{
		credentials: "include",
		headers: {
			"Content-Type": "application/json",
		},
	}
)
```

#### 4.2 Deploy to Vercel

1. Install Vercel CLI:

```bash
npm install -g vercel
```

2. Login to Vercel:

```bash
vercel login
```

3. Deploy from the web directory:

```bash
cd apps/web
vercel --prod
```

4. During deployment, Vercel will ask for:

   - **Project name**: `sculpt-web`
   - **Directory**: `./` (current directory)
   - **Override settings**: No (use defaults)

5. Set environment variables in Vercel dashboard:
   - Go to your project → Settings → Environment Variables
   - Add:
     - `NEXT_PUBLIC_API_URL`: `https://[YOUR-RAILWAY-DOMAIN]`
     - `NEXT_PUBLIC_SOCKET_URL`: `https://[YOUR-RAILWAY-DOMAIN]`

### 5. Update CORS and Socket.IO Configuration

#### 5.1 Update Backend CORS

1. In `apps/api/src/index.ts`, update CORS configuration:

```typescript
const io = new Server(server, {
	cors: {
		origin: [
			"https://[YOUR-VERCEL-DOMAIN].vercel.app",
			"https://[YOUR-CUSTOM-DOMAIN]",
		],
		methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
		credentials: true,
		allowedHeaders: ["Content-Type", "Authorization"],
	},
	// ... rest of config
})
```

2. Update Express CORS:

```typescript
app.use(
	cors({
		origin: [
			"https://[YOUR-VERCEL-DOMAIN].vercel.app",
			"https://[YOUR-CUSTOM-DOMAIN]",
		],
		credentials: true,
		methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
		allowedHeaders: ["Content-Type", "Authorization"],
	})
)
```

#### 5.2 Redeploy Backend

```bash
cd apps/api
railway up
```

## Environment Configuration

### Backend Environment Variables (.env)

```env
NODE_ENV=production
PORT=3001
DATABASE_URL=postgresql://postgres:[PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres
REDIS_URL=redis://default:[PASSWORD]@[ENDPOINT]:[PORT]
JWT_SECRET=[GENERATE-SECURE-SECRET]
COOKIE_SECRET=[GENERATE-SECURE-SECRET]
```

### Frontend Environment Variables

```env
NEXT_PUBLIC_API_URL=https://[YOUR-RAILWAY-DOMAIN]
NEXT_PUBLIC_SOCKET_URL=https://[YOUR-RAILWAY-DOMAIN]
```

## Post-Deployment

### 1. Verify Deployment

1. **Frontend**: Visit your Vercel domain
2. **Backend**: Test API endpoints at `https://[YOUR-RAILWAY-DOMAIN]/health`
3. **Database**: Verify Prisma connection
4. **Redis**: Check Redis connection in backend logs

### 2. Test Core Functionality

1. User registration and login
2. Project creation
3. Image upload and annotation
4. Real-time collaboration (Socket.IO)
5. File operations

### 3. Set Up Monitoring

1. **Vercel Analytics**: Enable in project settings
2. **Railway Metrics**: Monitor in Railway dashboard
3. **Supabase Monitoring**: Check database performance
4. **Redis Cloud Metrics**: Monitor cache performance

## Monitoring & Maintenance

### 1. Regular Checks

- **Daily**: Check application logs for errors
- **Weekly**: Monitor database performance and storage
- **Monthly**: Review costs and usage limits

### 2. Backup Strategy

- **Database**: Supabase provides automatic backups
- **Files**: Consider implementing cloud storage backup
- **Code**: Use Git for version control

### 3. Scaling Considerations

- **Database**: Upgrade Supabase plan when approaching limits
- **Backend**: Railway auto-scales based on usage
- **Frontend**: Vercel handles scaling automatically
- **Redis**: Upgrade Redis Cloud plan for more capacity

## Troubleshooting

### Common Issues

#### 1. CORS Errors

- Verify CORS origins in backend configuration
- Check that frontend URLs are correctly set
- Ensure credentials are properly configured

#### 2. Database Connection Issues

- Verify DATABASE_URL format
- Check Supabase project status
- Ensure IP allowlist includes Railway IPs

#### 3. Redis Connection Issues

- Verify REDIS_URL format
- Check Redis Cloud database status
- Ensure proper authentication

#### 4. Socket.IO Connection Issues

- Verify CORS configuration
- Check WebSocket transport settings
- Ensure proper SSL configuration

#### 5. File Upload Issues

- Check file size limits
- Verify storage permissions
- Monitor disk space usage

### Debug Commands

#### Backend Debugging

```bash
# Check Railway logs
railway logs

# Check environment variables
railway variables

# Restart service
railway service restart
```

#### Frontend Debugging

```bash
# Check Vercel deployment status
vercel ls

# View deployment logs
vercel logs [DEPLOYMENT-ID]

# Redeploy
vercel --prod
```

### Performance Optimization

#### 1. Database Optimization

- Add database indexes for frequently queried fields
- Use Prisma query optimization
- Monitor slow queries

#### 2. Redis Optimization

- Implement proper cache invalidation
- Use Redis pipelining for batch operations
- Monitor memory usage

#### 3. Frontend Optimization

- Enable Next.js optimizations
- Use Vercel Edge functions for dynamic content
- Implement proper image optimization

## Cost Management

### Free Tier Limits

- **Vercel**: Unlimited projects, 100GB bandwidth/month
- **Railway**: $5 credit/month
- **Supabase**: 500MB database, 50MB file storage
- **Redis Cloud**: 30MB, 30 connections

### Upgrade Triggers

- **Database**: When approaching 500MB limit
- **Backend**: When exceeding $5/month on Railway
- **Redis**: When needing more than 30 connections
- **Storage**: When exceeding 50MB file storage

### Cost-Effective Alternatives

- **Database**: Consider PlanetScale (free tier: 1GB)
- **Backend**: Render (free tier: 750 hours/month)
- **Redis**: Upstash (free tier: 10,000 requests/day)
- **File Storage**: Cloudinary (free tier: 25GB)

## Security Considerations

### 1. Environment Variables

- Never commit `.env` files to Git
- Use secure, randomly generated secrets
- Rotate secrets regularly

### 2. Database Security

- Use strong database passwords
- Enable Row Level Security (RLS) in Supabase
- Implement proper user authentication

### 3. API Security

- Validate all input data
- Implement rate limiting
- Use HTTPS for all communications

### 4. File Security

- Validate file types and sizes
- Implement proper access controls
- Scan uploaded files for malware

## Conclusion

This deployment guide provides a comprehensive approach to deploying Sculpt in production using free-tier services. The setup prioritizes ease of deployment while maintaining scalability for future growth.

### Next Steps

1. Follow the deployment steps sequentially
2. Test thoroughly after each step
3. Monitor performance and costs
4. Plan for scaling when approaching limits
5. Consider implementing additional monitoring and alerting

### Support Resources

- [Vercel Documentation](https://vercel.com/docs)
- [Railway Documentation](https://docs.railway.app/)
- [Supabase Documentation](https://supabase.com/docs)
- [Redis Cloud Documentation](https://redis.io/docs/cloud/)

For additional support or questions, refer to the project's issue tracker or documentation.
