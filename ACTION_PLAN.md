# ACTION PLAN — AI-Native Agency ("Agency OS")

> **สถานะ:** v1.3 · อัปเดต 2026-12-01 (Sprint 2 เสร็จ)
> **เจ้าของแผน:** Founder · **ที่ปรึกษาและผู้สร้างระบบ:** Claude
> **เอกสารนี้คือ:** แผนปฏิบัติการหลักของบริษัท ใช้ตัดสินใจ จัดลำดับงาน และติดตามความคืบหน้า อัปเดตทุกสัปดาห์
> **เอกสารคู่กัน:** [ENGINEERING_STANDARDS.md](ENGINEERING_STANDARDS.md) — มาตรฐานวิศวกรรมที่บังคับใช้กับโค้ดทุกบรรทัด
> **หลักการของเอกสาร:** ระบบของธุรกิจจริงระดับ enterprise ทุกอย่างที่สร้างต้องใช้กับลูกค้าจริง เงินจริง และข้อมูลจริงได้ **วันที่ในแผนเป็นเป้าหมาย ส่วน quality gate เป็นข้อบังคับ ถ้า gate ไม่ผ่านให้เลื่อนวัน ไม่ใช่ลดคุณภาพ**

---

## 0. สารบัญ

1. [เป้าหมายและหลักการ](#1-เป้าหมายและหลักการ)
2. [การตัดสินใจ (Decision Log)](#2-การตัดสินใจ-decision-log)
3. [ลูกค้ารายแรก: Sound Healing](#3-ลูกค้ารายแรก-sound-healing)
4. [สถาปัตยกรรม Agency OS](#4-สถาปัตยกรรม-agency-os)
5. [Critical Path: งานที่ต้องเริ่มวันแรกเพราะต้องรอ](#5-critical-path-งานที่ต้องเริ่มวันแรกเพราะต้องรอ)
6. [แผนปฏิบัติการ 12 สัปดาห์แรก](#6-แผนปฏิบัติการ-12-สัปดาห์แรก)
7. [แผนเดือนที่ 4–12](#7-แผนเดือนที่-412)
8. [สเปกของแต่ละ Engine](#8-สเปกของแต่ละ-engine)
9. [ฝั่งธุรกิจ: ขาย ราคา กฎหมาย ทีม](#9-ฝั่งธุรกิจ-ขาย-ราคา-กฎหมาย-ทีม)
10. [KPI และจังหวะการติดตามงาน](#10-kpi-และจังหวะการติดตามงาน)
11. [Risk Register](#11-risk-register)
12. [Sprint 1: สิ่งที่จะเริ่มสร้างทันที](#12-sprint-1-สิ่งที่จะเริ่มสร้างทันที)

---

## 1. เป้าหมายและหลักการ

### North Star

**เป็นเอเจนซี่อันดับหนึ่งของไทยด้าน "ยอดขายที่เพิ่มขึ้นจริงต่อบาทที่ลูกค้าจ่าย" โดยใช้คนน้อยที่สุดในตลาด**

### เป้าหมายที่วัดได้

| ช่วงเวลา                | ลูกค้า                                                            | ตัวชี้วัดหลัก                                                                                          |
| ---------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| สิ้นเดือนที่ 3 (ก.พ. 2027)  | ลูกค้า #1 (Sound Healing) ใช้ระบบเต็มรูปแบบ + pipeline ลูกค้าใหม่ 3 ราย | Case study ที่มีตัวเลขการจองและ lead เพิ่มเทียบ baseline, pen test ผ่านโดยไม่มีช่องโหว่ระดับ critical/high ค้าง |
| สิ้นเดือนที่ 6 (พ.ค. 2027)  | ลูกค้าจ่ายเงิน 8–12 ราย                                             | MRR คืนทุนค่าใช้จ่ายรายเดือน, gross margin ≥ 55%                                                        |
| สิ้นเดือนที่ 12 (พ.ย. 2027) | ลูกค้าจ่ายเงิน 15–25 ราย                                            | ลูกค้า 3–4 แบรนด์ต่อคน, gross margin ≥ 65%, พร้อมขอ SOC 2 Type I                                       |

### หลักการทำงาน 8 ข้อ

1. **System over headcount** — งานที่ทำซ้ำได้ครั้งที่สามต้องกลายเป็น workflow หรือ agent
2. **Human taste, machine scale** — คนตัดสินเรื่องกลยุทธ์ รสนิยม และความเสี่ยง ส่วน AI ผลิตงานจำนวนมาก
3. **Outcome-first** — ทุก engine ต้องผูกกับยอดขาย การจอง lead หรือต้นทุน ไม่ใช่วัดแค่จำนวนชิ้นงาน
4. **Enterprise-grade by default** — ทุกบรรทัดผ่าน [ENGINEERING_STANDARDS.md](ENGINEERING_STANDARDS.md) ทุกฟังก์ชันมีเทสต์ ความปลอดภัยและ performance คิดตั้งแต่แรก
5. **Ship weekly, never ship broken** — ส่งของที่ใช้ได้จริงทุกสัปดาห์ภายใต้ quality gate
6. **Autonomy is earned** — agent เริ่มจากร่างงานให้คนตรวจ แล้วค่อยได้สิทธิ์ทำเองเมื่อพิสูจน์ความแม่นยำได้ (ข้อ 4.4)
7. **Brand Brain compounds** — ทุกผลลัพธ์ถูกบันทึกกลับเข้าระบบ ยิ่งใช้นานยิ่งเก่ง
8. **Playbooks, not one-offs** — สร้าง engine ให้ใช้ได้ทุกธุรกิจ แล้วประกอบเป็น playbook ตามโมเดลธุรกิจ (บริการ B2B, บริการ B2C, e-commerce)

---

## 2. การตัดสินใจ (Decision Log)

### 2.1 คำตอบจาก Founder (2026-12-01, 2026-12-02)

| #   | เรื่อง                                                                            | คำตอบ                                                                                                                                                                       | ผลต่อแผน                                                                                                                                                                                   |
| --- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | ลูกค้ารายแรก                                                                      | **ธุรกิจ Sound Healing**: สอนคอร์สให้องค์กร (B2B) และจัด session ที่บ้านลูกค้า (B2C)                                                                                                   | Playbook แรกเปลี่ยนจาก e-commerce เป็น **ธุรกิจบริการ** จึงยก Conversation + Booking, B2B Pipeline และ Local Search ขึ้นมาก่อน ส่วน Commerce และ Creator Engine เลื่อนไปเดือนที่ 4–6 สำหรับลูกค้า e-commerce |
| D3  | งบประมาณ                                                                        | ไม่จำกัด ต้องการระบบที่สมบูรณ์ที่สุด                                                                                                                                                  | เลือก stack ระดับ enterprise ที่คุ้มค่าระยะยาว (ข้อ 2.2), ใช้ managed service ระดับสูง และจ้าง pen test ภายนอก ยังคงเก็บ cost ledger เพื่อคุม unit economics ของเอเจนซี่                                     |
| D4  | นิติบุคคล                                                                          | มีแล้ว                                                                                                                                                                        | ยื่นขอ API ทุกแพลตฟอร์มได้ทันทีใน W0                                                                                                                                                             |
| D5  | ทีม                                                                              | มีครบทุกตำแหน่ง                                                                                                                                                                | ตัดแผนจ้างงานออก เปลี่ยนเป็นการกำหนดความรับผิดชอบ (ข้อ 9.4)                                                                                                                                       |
| D9  | อนุมัติ ADR 0033 (Web Engine) และลำดับงาน                                           | **อนุมัติตามค่าที่แนะนำ (2026-12-02):** อนุมัติ แล้วเริ่ม Web 0 (research foundation, ข้อ 8.15.10) ต่อจาก Sprint 8 เพราะต้องใช้ creative registry, Keycloak และ Cloudflare ที่ขึ้นใน Sprint 7–8 | Web Engine ทั้งหมด (ข้อ 8.14)                                                                                                                                                                |
| D13 | อนุมัติรายการแหล่งข้อมูลวิจัยและกติกาการเก็บ (ตารางข้อ 8.15.4)                             | **อนุมัติตามค่าที่แนะนำ (2026-12-02):** อนุมัติตามตาราง: API ทางการ + ให้ chat อ่านหน้าสาธารณะทีละหน้า, ไม่ crawl, ไม่เก็บข้อมูลส่วนบุคคล; Pantip ใช้ได้หลังตรวจข้อตกลงการใช้งาน                      | ขั้น Research (Web 0)                                                                                                                                                                       |
| D14 | เป้าหมายและ conversion หลักของเว็บลูกค้า #1                                          | **อนุมัติตามค่าที่แนะนำ (2026-12-02):** B2C: เพิ่มเพื่อน LINE และขอจอง; B2B: ขอใบเสนอราคา; KPI วัดเทียบ baseline ที่ 30/90 วัน                                                             | Launch Brief (ขั้น intake)                                                                                                                                                                  |
| D17 | แหล่ง demand ของแบรนด์ที่ไม่มีเว็บ (ไม่มี Search Console และยังไม่มี token Keyword Planner) | **ตัดสิน 2026-12-03:** รับปริมาณค้นหาที่ Founder export เองจาก Google Ads Keyword Planner ของตัวเอง ส่งผ่าน MCP แล้วคนอนุมัติใน Console; **ไม่ลดเกณฑ์** `DOSSIER_THRESHOLDS` หรือสูตรคะแนน    | ADR 0045: `opportunities_ranked` ผ่านได้สำหรับแบรนด์ที่ไม่มีเว็บ (ลูกค้า #1)                                                                                                                         |

### 2.2 Tech Stack (ตัดสินใจแล้ว แต่ละข้อจะมี ADR ใน `docs/adr/`)

v1.1 ปรับจาก v1.0 เพื่อให้เป็น stack ระดับ enterprise ที่คุ้มค่าในระยะยาว: รวมทุกอย่างไว้บน cloud เดียวเพื่อขอบเขตความปลอดภัยเดียว, เก็บข้อมูลในภูมิภาค และใช้ durable workflow มาตรฐานอุตสาหกรรม

| #   | เรื่อง                       | การตัดสินใจ                                                                                                                                                                                                                                                                                                             | เหตุผลระยะยาว                                                                                           |
| --- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| A1  | ภาษา                       | **TypeScript (Node.js 24 LTS)** ทั้งระบบ + **Python** เฉพาะ ML service                                                                                                                                                                                                                                                  | ภาษาเดียวทั้ง frontend, backend และ agent ทำให้ดูแลและย้ายคนข้ามส่วนได้                                         |
| A2  | สถาปัตยกรรม                 | **Modular monolith + hexagonal + bounded contexts**                                                                                                                                                                                                                                                                   | Deploy และดีบักง่ายกว่า microservices แต่ขอบเขตชัดพอจะแยก service ได้เมื่อจำเป็น                                 |
| A3  | API                        | **Fastify + Zod**, REST + **OpenAPI 3.1**, มีเวอร์ชัน (`/v1`)                                                                                                                                                                                                                                                            | Fastify เร็วและเบา, domain ไม่ผูกกับ framework, Zod เป็นแหล่งเดียวของ validation และเอกสาร API                |
| A4  | ฐานข้อมูล                    | **PostgreSQL** + **pgvector** + **RLS** — ระยะที่ 1: DigitalOcean Managed PostgreSQL 17 (ADR 0026); ระยะถัดไป: Amazon Aurora                                                                                                                                                                                             | Postgres คือฐานข้อมูลที่ปลอดภัยที่สุดสำหรับระยะยาว, pgvector ทำให้ไม่ต้องแยก vector DB, RLS แยกข้อมูลลูกค้าที่ระดับฐานข้อมูล |
| A5  | Data access                | **SQL-first migrations + Kysely** (type generate จาก schema จริง)                                                                                                                                                                                                                                                      | คุม SQL และ performance ได้เต็มที่ ไม่มี ORM magic และ type ตรงกับ DB เสมอ                                     |
| A6  | Workflow                   | **Temporal (Temporal Cloud)**                                                                                                                                                                                                                                                                                         | มาตรฐานสำหรับงานยาว, retry, รออนุมัติจากคน (signal) และ saga; รองรับ agent ที่ทำงานหลายขั้นได้อย่างทนทาน          |
| A7  | Cache / Rate limit         | **Valkey** — ระยะที่ 1: managed caching ของ DigitalOcean (ตรวจใน Sprint 7); ระยะถัดไป: Amazon ElastiCache                                                                                                                                                                                                                | Rate limit ต่อ tenant, cache และ distributed lock                                                       |
| A8  | Cloud                      | **ระยะที่ 1: DigitalOcean region สิงคโปร์ (SGP1)** ทั้งระบบ (ADR 0026, ตัดสินโดย Founder 2026-12-01); ย้ายไป **AWS** (ภูมิภาคไทยถ้าพร้อม) เมื่อถึง revisit trigger ใน ADR 0026                                                                                                                                                        | ข้อมูลอยู่ใกล้ผู้ใช้และสอดคล้องกับ PDPA, มีบริการ security ครบที่สุด                                                  |
| A9  | Account structure          | **ระยะที่ 1:** DigitalOcean team บังคับ MFA, project/VPC/DB cluster แยก `staging` และ `prod`, `dev` ในเครื่อง; **ระยะถัดไป:** AWS Organizations / Control Tower                                                                                                                                                              | แยก blast radius, audit log กลางที่แก้ไขไม่ได้ และพร้อมสำหรับ SOC 2 / ISO 27001                               |
| A10 | Compute                    | **ระยะที่ 1:** DigitalOcean App Platform (API, worker, Keycloak, web) ใน VPC + **Cloudflare** (DNS, TLS, WAF, DDoS); **ระยะถัดไป:** ECS Fargate + CloudFront + AWS WAF                                                                                                                                                   | ไม่ต้องดูแล server หรือ Kubernetes cluster และขยายได้ตามโหลด                                                |
| A11 | IaC                        | **Terraform** (เข้ากันได้กับ OpenTofu)                                                                                                                                                                                                                                                                                    | Infra ทุกชิ้นอยู่ในโค้ด ผ่าน review และทำซ้ำได้                                                                 |
| A12 | Storage                    | **ระยะที่ 1:** DigitalOcean Spaces (S3-compatible, private, signed URL); **ระยะถัดไป:** Amazon S3 + KMS                                                                                                                                                                                                                  | อยู่ใน security perimeter เดียวกับระบบทั้งหมด                                                                |
| A13 | Identity                   | **Keycloak ติดตั้งเอง** (OIDC, MFA, passkey, SSO ให้ลูกค้าองค์กร, OAuth สำหรับ MCP) ตาม ADR 0026 แทน WorkOS                                                                                                                                                                                                                   | ข้อมูลผู้ใช้อยู่กับระบบของเรา ไม่มีค่าใช้จ่ายต่อผู้ใช้ และไม่ต้องเขียนส่วนเข้ารหัสเอง ระบบสิทธิ์ยังเป็นของ Agency OS               |
| A14 | Secrets                    | **ระยะที่ 1:** App Platform encrypted variables (ต้นทางเป็นไฟล์ SOPS + age) และ envelope encryption ใน PostgreSQL สำหรับ secret ที่ระบบเขียนเอง (ADR 0026); **ระยะถัดไป:** AWS Secrets Manager + KMS                                                                                                                            | Rotation อัตโนมัติ และ OAuth token ของลูกค้าถูกเข้ารหัสแยก                                                     |
| A15 | LLM                        | **งานคิดและร่างทำใน Claude chat ผ่าน MCP connector (ADR 0030)** ระบบเตรียมข้อมูล ตรวจสิทธิ์ และให้คนอนุมัติ ไม่ต้องใช้ API key; ทางสำรองสำหรับงานอัตโนมัติ: **Claude ผ่าน Anthropic API** + model routing: **Opus 5.5** (กลยุทธ์และงานซับซ้อน), **Sonnet 5.5** (agent ทั่วไป), **Haiku 5.5** (งานปริมาณมาก) และ **Amazon Bedrock** เป็นช่องทางสำรอง | คุณภาพภาษาไทยดี คุมต้นทุนตามงาน และมีช่องทางสำรองเมื่อ API หลักมีปัญหา                                             |
| A16 | Creative generation        | Provider abstraction สำหรับภาพ วิดีโอ และเสียง เลือกผู้ให้บริการจาก bake-off                                                                                                                                                                                                                                                   | โมเดลเปลี่ยนเร็ว ต้องเปลี่ยนได้โดยไม่แก้ทั้งระบบ                                                                  |
| A17 | Frontend                   | **Next.js + React + TypeScript + Tailwind + shadcn/ui** รันเป็น container บน DigitalOcean App Platform (ระยะที่ 1)                                                                                                                                                                                                        | มาตรฐานอุตสาหกรรม และอยู่ใน perimeter เดียวกับระบบ                                                          |
| A18 | Observability              | **OpenTelemetry** (ไม่ผูก vendor) → backend ตาม ADR (Datadog หรือ Grafana Cloud) + **Sentry** + **Langfuse** (self-host)                                                                                                                                                                                                 | เปลี่ยน vendor ได้โดยไม่แก้โค้ด และเห็นทุก LLM call                                                            |
| A19 | Testing                    | Vitest, Testcontainers, Playwright, fast-check, Stryker, k6 และ eval harness                                                                                                                                                                                                                                          | ครบทุกชั้นตาม ENGINEERING_STANDARDS ข้อ 6                                                                  |
| A20 | Quality & security tooling | typescript-eslint (strict), Prettier, dependency-cruiser, Squawk, gitleaks, Semgrep, CodeQL, osv-scanner, Trivy, Checkov, Renovate                                                                                                                                                                                    | บังคับมาตรฐานด้วยเครื่องมือ ไม่พึ่งความจำของคน                                                                  |
| A21 | Repo                       | **pnpm + Turborepo** monorepo บน **GitHub** (branch protection, CODEOWNERS)                                                                                                                                                                                                                                           | ทั้งระบบอยู่ในที่เดียว build เร็วด้วย cache                                                                     |
| A22 | n8n                        | **ไม่ใช้ในระบบ production**                                                                                                                                                                                                                                                                                             | งานทุกชิ้นต้องทดสอบได้ ทำ version control ได้ และผ่าน security review                                         |

### 2.3 ยังรอ Founder ตัดสินใจ

| #   | คำถาม                                                 | ค่าที่แนะนำ                                                                                                                                     | บล็อกอะไร                                | ภายใน        |
| --- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------ |
| D2  | ลูกค้ารายที่ 2–3 ที่จะตามมา                                 | ธุรกิจบริการแบบเดียวกัน (wellness, คลินิกความงาม, ฟิตเนส, คอร์สองค์กร) เพื่อใช้ playbook เดิม                                                              | Pipeline การขาย                         | W6           |
| D6  | ชื่อแบรนด์ของเอเจนซี่และโดเมน                              | Founder เลือก                                                                                                                                 | ชื่อ OAuth app, IdP, โดเมนของระบบ และสัญญา | W0           |
| D7  | ระดับที่ยอมให้ AI ใช้งบโฆษณาเอง                            | เริ่ม L1 (แนะนำเท่านั้น) และขึ้น L3 ภายในกรอบ ±20% ต่อวันหลังพิสูจน์ 4 สัปดาห์                                                                              | Media Engine                            | W10          |
| D8  | ระบบจองและรับชำระเงินที่ลูกค้า #1 ใช้อยู่                      | ถ้ามีระบบอยู่แล้วให้เชื่อมต่อ ถ้าไม่มี เราสร้าง Booking Engine เอง และรับชำระผ่าน hosted payment page ของ payment provider ไทย (ไม่แตะข้อมูลบัตรเอง)            | Booking Engine                          | W1           |
| D10 | เว็บของลูกค้า #1 จะอยู่ที่ไหน                                | ถ้ายังไม่มีเว็บหรือเว็บเดิมแก้ยาก ให้เราโฮสต์ (`managed`) ถ้ามี server หรือ CMS ที่ต้องใช้ต่อ ให้เชื่อมผ่าน adapter (`client_static` / `client_git` / `client_cms`) | การเตรียม deploy target และขอ credential | Web 2        |
| D11 | ความเป็นเจ้าของโค้ดและคอนเทนต์ของเว็บเมื่อจบสัญญา             | ลูกค้าเป็นเจ้าของคอนเทนต์และ repo ของเว็บตัวเองเมื่อชำระครบ ส่วน site-kit เป็นของเอเจนซี่และให้ license ใช้ต่อ                                               | สัญญาบริการ (ข้อ 9.5)                      | Web 2        |
| D12 | จำนวนดีไซน์และรอบแก้ที่รวมในแพ็กเกจ                         | 3 ดีไซน์ต่อรอบ แก้ได้ 2 รอบ รอบเกินคิดเพิ่ม                                                                                                           | ราคา (ข้อ 9.2)                           | Web 1        |
| D15 | ใช้ผู้ให้บริการ social listening ภาษาไทยแบบมี license หรือไม่ | ยังไม่บังคับ ทดลอง 1 รายใน Web 0 ถ้าข้อมูลจาก API + การอ่านทีละหน้าไม่พอ ต้องมี DPA และผ่านการประเมิน R11                                                   | คุณภาพของ voice of customer              | ระหว่าง Web 0 |
| D16 | นโยบายภาพที่สร้างด้วย AI บนเว็บแบรนด์                       | ใช้ภาพจริงก่อน; ภาพสร้างใช้ได้เฉพาะภาพบรรยากาศหรือพื้นหลัง ห้ามสร้างภาพคนที่ดูเป็นลูกค้า/พนักงานจริง และบันทึกที่มาใน creative registry                              | ขั้น Content (Web 2)                      | ก่อน Web 2    |

---

## 3. ลูกค้ารายแรก: Sound Healing

### 3.1 โมเดลธุรกิจของลูกค้า

| ช่องทาง                             | ลูกค้า                           | ผู้ตัดสินใจ                              | วงจรการขาย                                           | ช่องทางหลัก                                                            |
| ---------------------------------- | ------------------------------ | ------------------------------------ | ---------------------------------------------------- | -------------------------------------------------------------------- |
| **คอร์สและ workshop ให้องค์กร (B2B)** | บริษัท, ทีม HR, โปรแกรม wellbeing | HR / People / Wellbeing lead, ผู้บริหาร | หลายสัปดาห์ถึงหลายเดือน ผูกกับงบประมาณประจำปีและกิจกรรมองค์กร | LinkedIn, outbound, เว็บไซต์, Google Search, การแนะนำต่อ                |
| **Session ที่บ้าน (B2C)**             | บุคคล, ครอบครัว, กลุ่มเพื่อน         | ตัวลูกค้าเอง                            | สั้น ตัดสินใจจากความเชื่อมั่นและรีวิว                          | Instagram, TikTok, Facebook, LINE OA, Google Maps / Business Profile |

### 3.2 สิ่งที่ Agency OS ต้องทำให้ลูกค้ารายนี้

1. **เข้าใจแบรนด์ลึก** — Brand Brain รู้ทั้งปรัชญา เครื่องดนตรี ประเภท session ราคา พื้นที่ให้บริการ และข้อห้าม
2. **เปลี่ยนความสนใจเป็นการจองอัตโนมัติ** — LINE OA ตอบคำถาม คัดกรอง เช็กวันว่าง จอง เตือนนัด และชวนจองซ้ำ
3. **สร้าง pipeline องค์กร** — หาองค์กรเป้าหมาย ร่างข้อความติดต่อ สร้าง proposal และใบเสนอราคา และติดตามผล
4. **ผลิตคอนเทนต์จากของจริง** — ตัดคลิปจากวิดีโอ session จริง ใส่คำบรรยายไทย และสร้างโพสต์ให้ความรู้ (เสียงต้องเป็นของจริงเพื่อความน่าเชื่อถือ AI ทำหน้าที่ตัดต่อ เขียน และจัดรูปแบบ)
5. **ให้ถูกค้นเจอ** — Google Business Profile, รีวิว, SEO ภายในพื้นที่ และ GEO (ถูกพูดถึงเมื่อคนถาม AI ว่า "sound healing ที่ไหนดี")
6. **พิสูจน์ผล** — วัด lead, การจอง, อัตราจองซ้ำ และดีลองค์กรเทียบกับ baseline

### 3.3 ข้อควรระวังเฉพาะธุรกิจนี้ (ใส่เป็น guardrail ใน Brand Brain)

- **ห้ามกล่าวอ้างว่ารักษาโรค** หรือแทนการรักษาทางการแพทย์ ใช้ภาษาเชิงประสบการณ์และความผ่อนคลาย ให้ทนายตรวจรายการคำต้องห้ามตามกฎหมายคุ้มครองผู้บริโภคและนโยบายโฆษณาของแต่ละแพลตฟอร์ม
- **ความปลอดภัยของ session ที่บ้าน** — ระบบจองต้องเก็บที่อยู่อย่างปลอดภัย (ข้อมูลส่วนบุคคล) และมีขั้นตอนยืนยันลูกค้าก่อนส่งผู้ให้บริการ
- **ข้อมูลติดต่อ B2B ก็เป็นข้อมูลส่วนบุคคลตาม PDPA** — ต้องมีฐานทางกฎหมาย บันทึกแหล่งที่มา และมีช่องทางขอเลิกรับการติดต่อ ห้าม scrape แพลตฟอร์มที่ข้อตกลงการใช้งานไม่อนุญาต (เช่น LinkedIn)

---

## 4. สถาปัตยกรรม Agency OS

### 4.1 ภาพรวม

```
┌──────────────────────────────────────────────────────────────────┐
│ apps/portal (ลูกค้า)               apps/console (ทีมเอเจนซี่)       │
│ dashboard · อนุมัติงาน · สั่งงานด้วยแชต · รายงาน                      │
├──────────────────────────────────────────────────────────────────┤
│ apps/api (Fastify): REST/OpenAPI · webhooks (LINE, ads, booking) │
│ CloudFront + WAF · IdP (OIDC/SSO/MFA) · rate limit (Valkey)      │
├──────────────────────────────────────────────────────────────────┤
│ apps/worker (Temporal): workflows · approval signals · schedules │
│ kill switch · budget guardrails · outbox relay                   │
├──────────────────────────────────────────────────────────────────┤
│ ENGINES (bounded contexts)                                       │
│ Reporting · Conversation · Booking · Content · Local Search ·    │
│ B2B Pipeline · Media · Insight · Experiment · CRM ·              │
│ Commerce · Creator · Web                                         │
├──────────────────────────────────────────────────────────────────┤
│ Agent Runtime: model router · tool allowlist · evals · tracing   │
├──────────────────────────────────────────────────────────────────┤
│ BRAND BRAIN (ต่อแบรนด์): profile · voice · offers · audiences ·    │
│ assets · learnings · guardrails (claims, compliance)             │
├──────────────────────────────────────────────────────────────────┤
│ PLATFORM: tenancy · identity & access · audit (hash chain) ·     │
│ approvals · cost ledger · connectors · PDPA consent & retention  │
├──────────────────────────────────────────────────────────────────┤
│ DATA: Aurora PostgreSQL (RLS, pgvector) · Valkey · S3 · KMS      │
└──────────────────────────────────────────────────────────────────┘
```

### 4.2 โครงสร้าง Repo

```
agency-os/
├── apps/
│   ├── api/               # Fastify HTTP + webhook receivers (composition root)
│   ├── worker/            # Temporal workers (composition root)
│   ├── console/           # Ops Console (Next.js) + Client Portal ที่ /portal (ADR 0039)
├── modules/               # bounded contexts — แต่ละตัวมี domain/ application/ infrastructure/ interface/
│   ├── identity-access/
│   ├── tenancy/
│   ├── brand-brain/
│   ├── approvals/
│   ├── reporting/
│   ├── conversation/
│   ├── booking/
│   ├── content/
│   ├── local-search/
│   ├── pipeline/          # B2B pipeline
│   ├── media/
│   ├── insight/
│   ├── experiment/
│   ├── crm/
│   ├── commerce/
│   ├── creator/
│   └── web/               # Web Engine: design directions, sites, pages, deploy targets (ADR 0033)
├── platform/              # shared kernel ที่ไม่มี business logic
│   ├── config/            # typed env (Zod), fail-fast
│   ├── db/                # migrations (SQL), Kysely, RLS helpers, tenant context
│   ├── errors/            # Result type, error catalog
│   ├── observability/     # OTel, logger + PII redaction
│   ├── security/          # crypto (KMS envelope), webhook signature, rate limit
│   ├── audit/             # append-only hash-chain audit log
│   ├── cost-ledger/
│   ├── agent-runtime/     # model router, tool registry, guardrails, tracing
│   ├── connectors/        # interface กลาง + adapter ต่อแพลตฟอร์ม
│   ├── generation/        # provider abstraction: image / video / voice
│   └── testing/           # Testcontainers fixtures, factories, fake clock
├── packages/site-kit/     # component library + design tokens ของเว็บลูกค้าทุกแบรนด์ (ADR 0033)
├── templates/brand-site/  # template ของ repo เว็บแต่ละแบรนด์ (ADR 0033)
├── services/ml/           # Python: forecasting, scoring
├── evals/                 # golden datasets + eval runners ต่อ agent
├── infra/terraform/       # landing zone, networking, data, compute, observability
└── docs/                  # adr/, runbooks/, threat-model/, data-catalog.md, api/
```

### 4.3 Data Model แกนกลาง (ฉบับย่อ)

```
Agency ─┬─ StaffUser (role: owner | strategist | creative | engineer | performance | ops)
        └─ Client (tenant) ─┬─ ClientUser (role: viewer | approver | admin)
                            └─ Brand ─┬─ BrandProfile (positioning, voice, guardrails, claims policy)
                                      ├─ Offer (session type / course: ราคา, ระยะเวลา, ความจุ, พื้นที่ให้บริการ)
                                      ├─ Practitioner ── Availability
                                      ├─ Contact (PDPA consent, source) ── Booking ── Feedback
                                      ├─ Account (องค์กร B2B) ── Opportunity ── Proposal ── Quote
                                      ├─ Conversation ── Message (LINE / Messenger)
                                      ├─ Asset (ภาพ วิดีโอ เสียง + สิทธิ์การใช้)
                                      ├─ ContentItem ── Publication
                                      ├─ Connection (platform, encrypted tokens)
                                      ├─ Campaign ── PerformanceDaily (partitioned)
                                      ├─ Experiment ── Learning
                                      ├─ Site ── DesignDirection · Page ── PageVersion · DeployTarget ── Deployment
                                      └─ Review (Google, social)
Cross-cutting: AuditEvent (hash chain) · ApprovalRequest · CostEntry · OutboxEvent · ConsentRecord
ทุกตาราง: tenant_id + FORCE RLS · UUIDv7 · timestamptz
```

### 4.4 Autonomy Levels: กฎการปล่อยให้ AI ทำเอง

| ระดับ                         | ความหมาย                         | ตัวอย่าง                        | เงื่อนไขการเลื่อนระดับ                              |
| ---------------------------- | -------------------------------- | ----------------------------- | ---------------------------------------------- |
| **L0 Draft**                 | AI ร่าง คนแก้และส่งเอง              | ร่าง proposal องค์กร            | —                                              |
| **L1 Recommend**             | AI เสนอพร้อมเหตุผล คนกดอนุมัติ        | เสนอการปรับงบ, เสนอโพสต์        | ข้อเสนอถูกอนุมัติโดยไม่ต้องแก้ ≥ 80% ติดต่อกัน 4 สัปดาห์    |
| **L2 Act with approval**     | AI เตรียมงานพร้อม คนกดปุ่มเดียว       | ยืนยันการจอง, ส่งข้อความ outbound | ไม่มีเหตุการณ์ร้ายแรงเลย 4 สัปดาห์                    |
| **L3 Act within guardrails** | AI ทำเองภายในกรอบและรายงานภายหลัง | ตอบแชตคำถามทั่วไป, เตือนนัด       | ผลลัพธ์ดีกว่าหรือเท่ากับคน และลูกค้ายินยอมเป็นลายลักษณ์อักษร |
| **L4 Autonomous**            | AI ทำเองเต็มรูปแบบ คนตรวจย้อนหลัง    | ติดแท็กข้อมูล, สรุปแชต             | เฉพาะงานที่ไม่กระทบเงินหรือภาพลักษณ์สาธารณะ           |

**กฎเหล็ก:** ทุก agent มี kill switch แยกต่อลูกค้า ทุกการกระทำเข้า audit log และทุกการใช้เงินมีเพดาน

---

## 5. Critical Path: งานที่ต้องเริ่มวันแรกเพราะต้องรอ

การขอสิทธิ์ API อาจใช้เวลาหลายวันถึงหลายสัปดาห์ จึงต้องยื่นทั้งหมดใน W0 ระหว่างรอจะใช้ CSV import หรือ read-only access เป็นทางสำรอง

| #   | รายการ                                                                                          | ใช้ทำอะไร                              | ผู้รับผิดชอบ                               | ทางสำรองระหว่างรอ                                    |
| --- | ----------------------------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------- | --------------------------------------------------- |
| C1  | DigitalOcean team (MFA) + Cloudflare (ระยะที่ 1, ADR 0026)                                        | Infra ทั้งหมด                           | Founder (billing) + Claude (Terraform) | พัฒนาในเครื่องด้วย container                            |
| C2  | Temporal Cloud, Anthropic API (org), GitHub org, observability vendor (IdP ติดตั้งเองตาม ADR 0026) | แพลตฟอร์มหลัก                           | Founder (billing) + Claude             | Temporal dev server ในเครื่อง                         |
| C3  | LINE Official Account ของลูกค้า #1 + Messaging API                                                | Conversation + Booking                | Founder ประสานลูกค้า + Claude            | LINE OA ทดสอบของเอเจนซี่                              |
| C4  | Meta Business verification + Meta App (Marketing API, Conversions API)                          | โฆษณาและวัดผล FB/IG                    | Founder (เอกสาร) + Claude              | Export CSV                                          |
| C5  | Google Ads API developer token + Google Business Profile API                                    | โฆษณา Google และ Local Search         | Founder + Claude                       | CSV, จัดการ profile ด้วยมือ                            |
| C6  | GA4 + Google Search Console ของลูกค้า #1                                                          | วัดผลเว็บและ SEO                        | Claude                                 | —                                                   |
| C7  | TikTok for Business API                                                                         | โฆษณาและคอนเทนต์ TikTok                | Founder + Claude                       | CSV                                                 |
| C8  | LinkedIn: ประเมินช่องทางที่ถูกต้องตามข้อตกลง (Marketing API, Sales Navigator ใช้งานด้วยมือ)               | B2B Pipeline                          | Founder + Claude                       | Outbound ทางอีเมลจากแหล่งข้อมูลที่ถูกต้อง                   |
| C9  | Payment provider ไทย (hosted payment page)                                                      | มัดจำการจอง                            | Founder (สัญญาและ KYC)                  | ชำระแบบโอนและยืนยันด้วยคน                              |
| C10 | เอกสารกฎหมาย: สัญญาบริการ, DPA, privacy policy และรายการคำกล่าวอ้างต้องห้ามสำหรับ wellness             | ขายและเก็บข้อมูลได้ถูกต้อง                  | Founder + ทนาย                         | —                                                   |
| C11 | Penetration test vendor (จองคิวล่วงหน้า)                                                           | ทดสอบก่อนเปิด production เต็มรูปแบบ       | Founder                                | —                                                   |
| C12 | YouTube Data API key + ขอเพิ่ม quota ถ้าจำเป็น                                                      | เทรนด์คอนเทนต์ในขั้น Research (ข้อ 8.15.4) | Founder (Google Cloud) + Claude        | chat เปิดดู YouTube ทีละหน้าแล้วบันทึกข้อสังเกต              |
| C13 | สมัครใช้ Google Trends API (alpha) — **TO VERIFY** ว่าเปิดรับ                                        | ความสนใจตามเวลาและฤดูกาล               | Founder + Claude                       | chat เปิดดู trends.google.com แล้วบันทึกพร้อม URL         |
| C14 | Google Cloud API keys: PageSpeed Insights, CrUX, Places API (New) (ต้องผูก billing สำหรับ Places)  | Core Web Vitals และรีวิวของคู่แข่ง         | Founder (billing) + Claude             | วัดความเร็วด้วย Lighthouse ในเครื่อง, ดูรีวิวบน Maps ทีละราย |

> การกรอกฟอร์ม ยืนยันตัวตน สัญญา และการชำระเงินกับแพลตฟอร์ม Founder ต้องทำเอง ผมเตรียม checklist ข้อมูลที่ต้องใช้และตั้งค่าฝั่งเทคนิคให้

---

## 6. แผนปฏิบัติการ 12 สัปดาห์แรก

แผนนี้แบ่งเป็นสองเส้นที่วิ่งพร้อมกัน คือ **BUILD** และ **BUSINESS** ทุกช่วงมี **Exit criteria** ที่ต้องผ่านก่อนไปต่อ สัปดาห์ W4 ตรงกับช่วงปีใหม่ จึงวางงานไว้ครึ่งหนึ่งของปกติ

### W0 · 1–6 ธ.ค. 2026 — Foundation

**BUILD**

- [ ] ADR 001–022 ตามข้อ 2.2
- [ ] ตรวจบริการที่ต้องใช้ใน AWS ภูมิภาคไทย (Aurora PostgreSQL + pgvector, ElastiCache, ECS Fargate, WAF, Bedrock) แล้วยืนยัน A8
- [ ] Scaffold monorepo ครบทุก quality gate ใน CI (ENGINEERING_STANDARDS ข้อ 8.1) ตั้งแต่วันแรก
- [ ] Local dev environment: Postgres + pgvector, Valkey และ Temporal dev server ใน container
- [ ] Terraform landing zone: Organizations, IAM Identity Center (MFA), CloudTrail ทั้งองค์กร, GuardDuty, Security Hub และ AWS Config
- [ ] Threat model v0 ของทั้งระบบ

**BUSINESS**

- [ ] **Discovery workshop กับลูกค้า #1:** บริการและราคา, ความจุและตารางผู้ให้บริการ, พื้นที่ให้บริการ, ลูกค้าในอุดมคติ (B2B และ B2C), ช่องทางและผลงานปัจจุบัน, รีวิวและ testimonial, asset ที่มี และข้อห้าม
- [ ] ยื่น C1–C9 และเริ่ม C10–C11
- [ ] ตัดสินใจ D6 และ D8

**Exit criteria:** CI รันทุก gate ผ่านบน scaffold ว่าง, landing zone ขึ้นแล้ว และเอกสาร discovery ได้รับการยืนยันจากลูกค้า

### W1–W2 · 7–20 ธ.ค. — Platform Core

**BUILD**

- [ ] `platform/db`: migration แกนกลาง, RLS (FORCE), app role ที่ไม่มี BYPASSRLS, tenant context และ **tenant isolation suite**
- [ ] `identity-access` + `tenancy`: เชื่อม IdP, RBAC ทั้งฝั่งพนักงานและลูกค้า, deny by default และ authorization test suite
- [ ] `platform/audit` (hash chain), `approvals` (Temporal signal), `cost-ledger` และ transactional outbox
- [ ] `apps/api`: Fastify skeleton, OpenAPI, error model, rate limit, security headers และ health check
- [ ] `platform/observability`: OTel, logger ที่ redact PII และ Sentry
- [ ] Pipeline deploy ไป staging (ECS) ผ่าน CI

**Exit criteria:** Deploy staging ผ่าน CI ได้, isolation suite และ authorization suite ผ่าน 100%, endpoint ตัวอย่างผ่าน performance budget และ threat model v1

### W3 · 21–27 ธ.ค. — Brand Brain v1 + Measurement ของลูกค้า #1

**BUILD**

- [ ] `brand-brain`: ingest (PDF, เว็บไซต์, เอกสารบริการ, testimonial) → BrandProfile แบบมีโครงสร้าง → retrieval (pgvector, HNSW) → **Brand Voice & Claims Checker** (ตรวจทั้งน้ำเสียงและคำกล่าวอ้างต้องห้าม)
- [ ] Eval set ของ voice/claims checker ≥ 50 เคสภาษาไทย
- [ ] Measurement plan ของลูกค้า #1: event (เพิ่มเพื่อน LINE, ขอจอง, จองสำเร็จ, ฟอร์มองค์กร, ขอ proposal), GA4, Meta Conversions API ฝั่ง server และมาตรฐาน UTM

**BUSINESS**

- [ ] ลูกค้า #1 และ Creative Director ตรวจรับ BrandProfile
- [ ] **บันทึก baseline** (lead, การจอง, อัตราจองซ้ำ, ดีลองค์กร และต้นทุนต่อการจอง) เพื่อพิสูจน์ผลภายหลัง
  - ระบบพร้อมแล้ว (2026-12-14, ADR 0052): ใช้ prompt `baseline_report` ใน Claude chat เมื่อกำหนดวันเริ่มทำการตลาด (อัตราจองซ้ำและต้นทุนต่อการจองยังไม่อยู่ในชุดตัวชี้วัด v1)

**Exit criteria:** BrandProfile ได้รับการยอมรับ, eval ของ checker ≥ 90% และ tracking ตรวจสอบแล้วว่าทำงานถูกต้อง

### W4 · 28 ธ.ค.–3 ม.ค. — Hardening (สัปดาห์ปีใหม่)

- [ ] Internal security review รอบที่ 1 (platform core)
- [ ] เพิ่ม mutation testing ให้ domain หลัก
- [ ] Design doc + ADR ของ Conversation, Booking และ Reporting

### W5 · 4–10 ม.ค. — Reporting Engine v1

- [ ] Connector: GA4, Meta (read), LINE statistics และ Google Business Profile (เมื่อได้สิทธิ์) + CSV import
- [ ] Data sync รายวันแบบ idempotent และ backfill ได้ → ตาราง performance แบบ partition
- [ ] รายงานรายสัปดาห์ภาษาไทยอัตโนมัติ (อะไรเกิดขึ้น, ทำไม และควรทำอะไรต่อ) + anomaly alert
  - ✅ (2026-12-02, ADR 0034) Reporting Engine v1 ฝั่งตัวเลข: สรุปรายสัปดาห์แบบ deterministic (เทียบสัปดาห์ก่อนและค่าเฉลี่ย 4 สัปดาห์, ช่องทาง/แคมเปญที่เปลี่ยนมากที่สุด, ความสดของข้อมูล) + ตรวจความผิดปกติทุกเช้า 09:00 (วันเดียวกันของ 8 สัปดาห์ก่อน, median + MAD) แสดงในแท็บ "รายงาน" ของ Console และร่างรายงานภาษาไทยใน Claude chat ด้วย prompt `weekly_report`
  - ยังไม่ทำ: ส่งรายงานให้ลูกค้าอัตโนมัติตามเวลา (ตอนนี้ทีมตรวจร่างแล้วส่งเอง) และแจ้งเตือนความผิดปกติไป LINE/อีเมล (ต่อจาก outbox event `reporting.anomaly_detected`)

**Exit criteria:** ตัวเลขตรงกับแพลตฟอร์มต้นทาง (คลาดเคลื่อน ≤ 1%) และลูกค้า #1 ได้รับรายงานอัตโนมัติฉบับแรก

### W6–W7 · 11–24 ม.ค. — Conversation + Booking Engine v1

**BUILD**

- [x] `booking`: บริการ, ผู้ให้บริการ, วันว่าง (คำนึงเวลาเดินทางและพื้นที่ให้บริการ), การจอง, การเลื่อน/ยกเลิก และกันการจองซ้อนด้วย constraint ระดับ DB (เสร็จก่อนกำหนด 2026-12-02, ADR 0032; ยังไม่มีมัดจำจนกว่า C9 พร้อม)
- [ ] `conversation` (LINE OA): ตอบคำถามจาก Brand Brain, แนะนำประเภท session หรือคอร์ส, คัดกรอง (พื้นที่, จำนวนคน, วันที่, องค์กรหรือบุคคล), เสนอวันว่างและสร้างคำขอจอง
- [ ] Human handoff เมื่อเกินขอบเขต, ร้องเรียน หรือคำถามด้านสุขภาพ
- [ ] Flow อัตโนมัติ: ยืนยันนัด, เตือนนัด, ขอ feedback หลัง session และชวนจองซ้ำ
- [ ] ลูกค้าองค์กรที่ทักเข้ามาส่งต่อไปยัง B2B pipeline อัตโนมัติ
- [ ] Load test สำหรับแชตพร้อมกันจำนวนมาก

**Exit criteria:** Eval ความถูกต้องของคำตอบ ≥ 95%, ไม่แต่งข้อมูลบริการหรือราคาเลย (0 เคส), ไม่มีคำกล่าวอ้างทางการแพทย์ (0 เคส), handoff ทำงาน 100% และเปิดใช้จริงที่ L2

### W8–W9 · 25 ม.ค.–7 ก.พ. — Content Engine v1 + Local Search v1

**BUILD — Content**

- [ ] นำเข้าวิดีโอและเสียงจาก session จริง → ตัดคลิปช่วงเด่นอัตโนมัติ → คำบรรยายไทย → ขนาด 9:16, 4:5, 1:1
- [x] สร้างโพสต์ให้ความรู้ (carousel, caption, script) จาก Brand Brain: Claude chat ร่างผ่าน MCP (prompt `write_post`, `content_plan_week`) ระบบเก็บและบังคับกฎ (ADR 0037)
- [x] Claims checker + การอนุมัติก่อนเผยแพร่ + ตารางเผยแพร่: ตรวจคำต้องห้ามแบบ deterministic ฝั่ง server, อนุมัติผ่าน `content.review` และปฏิทินเวลาไทย (ยังไม่โพสต์อัตโนมัติ)
- [ ] คอนเทนต์ B2B: case study องค์กร, โพสต์ LinkedIn และ one-pager

**BUILD — Local Search**

- [ ] Google Business Profile: โพสต์อัตโนมัติ, ร่างคำตอบรีวิว (L1) และ flow ขอรีวิวหลัง session
- [ ] SEO ภายในพื้นที่: โครงสร้างหน้าบริการตามพื้นที่และ schema markup
- [ ] **GEO baseline:** วัดว่าแบรนด์ถูกพูดถึงในคำตอบของ AI assistant หรือไม่ สำหรับชุดคำถามเป้าหมาย

**Exit criteria:** ผลิตคอนเทนต์พร้อมใช้ ≥ 30 ชิ้นต่อสัปดาห์จาก footage จริง, อัตราผ่านการอนุมัติ ≥ 70% และ flow ขอรีวิวทำงานจริง

### W10–W11 · 8–21 ก.พ. — B2B Pipeline Engine v1 + Media Engine v1

**BUILD — B2B Pipeline**

- [x] ICP และรายชื่อองค์กรเป้าหมายจากแหล่งข้อมูลที่ถูกต้องตาม PDPA และข้อตกลงแพลตฟอร์ม (v1, ADR 0036)
- [x] Account research agent: สรุปองค์กร, โปรแกรม wellbeing ที่มี และจังหวะงบประมาณ (prompt `research_account` ในแชต)
- [ ] ร่างข้อความติดต่อเฉพาะองค์กร (คนอนุมัติก่อนส่งทุกข้อความ) + sequence ติดตามผล + ช่องทางเลิกรับ (ร่าง อนุมัติ และเลิกรับเสร็จแล้ว ยังเหลือ sequence ติดตามผล)
- [x] **Proposal & Quote Generator** จาก Brand Brain และ Offer (คนตรวจก่อนส่ง)
- [x] CRM pipeline: lead → คุยแล้ว → ส่ง proposal → เจรจา → ปิด และพยากรณ์รายได้

**BUILD — Media** (Media Engine L1 แบบ **proposals only**, ADR 0042: ระบบเสนอ คนอนุมัติ แล้วคนปรับใน Ads Manager เอง ยังไม่มีคำสั่งใดเขียนเข้าแพลตฟอร์มโฆษณา)

- [ ] Meta และ Google: แคมเปญ lead และแคมเปญพื้นที่ (local)
- [x] ข้อเสนอการปรับงบรายวันพร้อมเหตุผล (L1) และ anomaly alert (ข้อเสนอที่อ้างตัวเลขจริงและเก็บ snapshot ไว้ ADR 0042; anomaly alert จาก Reporting Engine ADR 0034; proposals only)
- [x] Guardrails: เพดานงบ, kill switch และ audit ทุกคำสั่ง (proposals only: kill switch เป็นคำสั่งที่บันทึกไว้และหยุดรับข้อเสนอ ต้องหยุดแคมเปญใน Ads Manager เองจนกว่าจะได้สิทธิ์เขียน D7)

**BUSINESS**

- [ ] ตัดสินใจ D7
- [ ] เริ่มใช้ระบบของเราเองหาลูกค้ารายที่ 2–3 (D2)

**Exit criteria:** ส่ง proposal ที่สร้างจากระบบให้องค์กรจริงอย่างน้อย 5 ฉบับ และ Media Engine เสนอการปรับงบที่ถูกอนุมัติ ≥ 70%

### W12 · 22–28 ก.พ. — Pen Test + Portal v1 + Case Study

- [ ] **External penetration test** และแก้ไขช่องโหว่ระดับ critical/high ทั้งหมด
- [ ] DR drill: กู้คืนฐานข้อมูลจาก PITR และวัด RTO/RPO จริง
- [x] Client Portal v1: dashboard, อนุมัติงาน, ดู pipeline และการจอง และดาวน์โหลดรายงาน (2026-12-02, ADR 0039: อยู่ใน `apps/console` ที่ `/portal` ใช้ BFF, Keycloak และ session เดิม; ลูกค้าที่มีแต่ role ฝั่งลูกค้าเข้าพอร์ทัลทันทีหลัง login และทีมเอเจนซี่ดูได้จากลิงก์ "มุมมองลูกค้า"; ไม่เพิ่มสิทธิ์ใด ๆ เพราะ role ลูกค้ามีสิทธิ์ที่พอร์ทัลใช้อยู่แล้ว และ `GET /v1/me` ส่ง permissions ของแต่ละ membership ให้หน้าเว็บซ่อนสิ่งที่ API จะปฏิเสธ)
- [ ] Case study #1 พร้อมตัวเลขเทียบ baseline
- [ ] Retrospective 90 วัน และปรับแผนเดือนที่ 4–6

**Exit criteria ของ 90 วัน:** ลูกค้า #1 ใช้ Brand Brain, Reporting, Conversation + Booking, Content, Local Search, B2B Pipeline และ Media L1 ใน production; pen test ไม่มีช่องโหว่ระดับ critical/high ค้าง; มีตัวเลขการจองหรือ lead ที่เพิ่มขึ้นเทียบ baseline

---

## 7. แผนเดือนที่ 4–12

### เดือน 4–6 (มี.ค.–พ.ค. 2027) — Prove & Package

| งาน               | รายละเอียด                                                             |
| ----------------- | --------------------------------------------------------------------- |
| CRM / Retention   | Membership และแพ็กเกจ, ทำนายการจองซ้ำ, flow ลูกค้าที่หายไป และ gift voucher |
| Experiment Engine | Backlog ที่ AI จัดลำดับ, A/B test และ Learning กลับเข้า Brand Brain         |
| Insight Engine    | Social listening ภาษาไทย, ติดตามคู่แข่ง และ morning brief                 |
| Media L2→L3       | ปรับงบเองภายในกรอบ หลังผ่านเงื่อนไขข้อ 4.4 และลูกค้ายินยอม                     |
| Commerce Engine   | สำหรับลูกค้า e-commerce: Shopee, Lazada และ TikTok Shop                  |
| Creator Engine    | KOC / affiliate และ wellness creator                                  |
| Portal v2         | สั่งงานด้วยแชต                                                           |
| Security          | Internal audit ตาม control ของ SOC 2                                  |

### เดือน 7–9 (มิ.ย.–ส.ค. 2027) — Scale & Differentiate

| งาน                      | รายละเอียด                                                                     |
| ------------------------ | ----------------------------------------------------------------------------- |
| GEO เต็มรูปแบบ             | แผนเพิ่มการถูกอ้างอิงในคำตอบของ AI assistant และวัดผลรายเดือน                        |
| Synthetic Consumer Panel | AI persona จากข้อมูลจริง ใช้ pre-test ข้อความและข้อเสนอ โดยต้องเทียบกับผลจริงก่อนนำไปขาย |
| Incrementality & MMM     | Holdout test และ Marketing Mix Model รองรับการคิดเงินตามผลลัพธ์                    |
| Creative Scoring         | โมเดลทำนายผลงานคอนเทนต์จากข้อมูลสะสม                                             |
| Compliance               | เริ่ม SOC 2 Type I และประเมิน ISO 27001                                          |

### เดือน 10–12 (ก.ย.–พ.ย. 2027) — Platform

| งาน             | รายละเอียด                                       |
| --------------- | ----------------------------------------------- |
| Enterprise OS   | ติดตั้ง Agency OS ให้แบรนด์ใหญ่ (ค่าติดตั้ง + license)    |
| Self-serve tier | ธุรกิจบริการขนาดเล็กใช้ Booking + Conversation ได้เอง |
| SaaS evaluation | ตัดสินใจแยก Agency OS เป็นผลิตภัณฑ์ SaaS              |
| Playbook ที่ 3    | เลือกจากข้อมูลว่า engine ไหนได้ผลดีที่สุด                |

---

## 8. สเปกของแต่ละ Engine

ทุก engine ต้องมี: เป้าหมายทางธุรกิจ, input/output, autonomy level เริ่มต้น, Definition of Done และ KPI และต้องผ่าน ENGINEERING_STANDARDS ข้อ 10

### 8.1 Brand Brain

- **เป้าหมาย:** ให้ทุก agent รู้จักแบรนด์ลึกเท่าคนที่ทำงานกับแบรนด์มา 2 ปี
- **Output:** BrandProfile แบบมีโครงสร้าง, retrieval API, Voice & Claims Checker และ Learning log
- **DoD v1:** ลูกค้าและ Creative Director ตรวจรับ, checker eval ≥ 90%, retrieval p95 < 150 ms
- **KPI:** อัตราที่งานผ่าน checker ในรอบแรก และจำนวน Learning ที่สะสม

### 8.2 Reporting Engine

- **เป้าหมาย:** ไม่ต้องมีคนเขียนรายงานอีก และลูกค้าเห็นคุณค่าทุกสัปดาห์
- **Autonomy:** L3 หลังผ่านการตรวจ 4 รอบแรก
- **DoD v1:** ตัวเลขคลาดเคลื่อน ≤ 1%, ส่งตรงเวลา 100% และ sync แบบ idempotent
- **ฐานข้อมูล:** ใช้ Data Foundation ข้อ 8.10 (sync ทุกชั่วโมงเข้า `analytics`) ถามข้อมูลข้ามแพลตฟอร์มได้ในคำถามเดียว และมี dashboard ที่ลูกค้าเปิดผ่านลิงก์ที่ต้อง login
- **KPI:** ชั่วโมงทำรายงานต่อลูกค้า (เป้า 0) และอัตราการเปิดอ่าน
- **ความคืบหน้า (2026-12-02, ADR 0034):** v1 อยู่ใน `modules/analytics` เพราะทุกตัวเลขมาจาก warehouse เดียวกัน (แยกเป็น module เมื่อต้องใช้ข้อมูลจาก engine อื่น เช่น Booking)
  - **ตัวเลข:** API `GET …/reports/weekly` สรุป 8 ตัวชี้วัด (คลิก/การแสดงผลจาก Search Console, เซสชัน/key events/รายได้จาก GA4, ค่าโฆษณา/ลีด/การซื้อจาก Meta) เทียบสัปดาห์ก่อนและค่าเฉลี่ย 4 สัปดาห์ พร้อมช่องทางและแคมเปญที่เปลี่ยนมากที่สุด และบอกว่าแหล่งไหนข้อมูลยังไม่ครบ
  - **ความผิดปกติ:** Temporal schedule 09:00 (เวลาไทย) ตรวจ 7 วันล่าสุดที่ข้อมูลนิ่งแล้ว เทียบกับ median ของวันเดียวกันใน 8 สัปดาห์ก่อน ต้องผ่านทั้ง robust z-score และ % ที่เปลี่ยน (info ≥ 3σ และ 25%, warning ≥ 4σ และ 40%, critical ≥ 6σ และ 60%) ตัวเลขน้อยกว่าเกณฑ์ขั้นต่ำไม่แจ้ง เก็บใน `analytics.anomalies` แบบ idempotent พร้อม outbox event และทีมกด "รับทราบ" ได้ (audit)
  - **ร่างรายงาน:** MCP `get_weekly_summary`, `list_anomalies` และ prompt `weekly_report` ให้ Claude chat เขียนภาษาไทย 3 หัวข้อจากตัวเลขในเครื่องมือเท่านั้น
  - **Dashboard ของลูกค้า (2026-12-02, ADR 0039):** Client Portal แสดงตัวเลขสำคัญของสัปดาห์เทียบสัปดาห์ก่อน ความผิดปกติที่ยังเปิดอยู่ (อ่านอย่างเดียว) และดาวน์โหลด CSV ของสรุปรายสัปดาห์และตัวเลขรายวัน
  - **Baseline และรายงานความคืบหน้ารายสัปดาห์/รายเดือน (2026-12-14, ADR 0052):** แยกเป็น `modules/reporting` ตาม revisit trigger ของ ADR 0034
    - **ตัวชี้วัด 23 ตัว** จากทุก engine: analytics, รีวิวและดาว (Local Search), ดีล B2B, การจอง และคอนเทนต์ที่เผยแพร่ บวกตัวเลขที่ทีมบันทึกเอง คือเพื่อน LINE, ผู้ติดตาม 4 แพลตฟอร์ม และจำนวนคนทักมาสอบถาม
    - **ไม่มีข้อมูลคือ "ยังไม่ได้วัด" ไม่ใช่ 0** จึงไม่เกิดการเติบโตปลอมในวันที่เพิ่งเชื่อมแหล่งข้อมูล
    - **Baseline:** แช่แข็งตัวเลข 28/56/90 วันก่อนวันเริ่มทำการตลาด แบรนด์มี baseline ปัจจุบันได้ชุดเดียว เปลี่ยนต้องให้เหตุผลและเก็บชุดเดิมเป็นประวัติ (audit)
    - **รายงาน:** สัปดาห์ (จันทร์–อาทิตย์) หรือเดือนปฏิทิน คำนวณสดทุกครั้ง เทียบกับช่วงก่อนและ baseline พร้อมผลตัดสินต่อตัวชี้วัด, ตัวที่ขึ้น/ลงมากสุด และตัวที่ยังไม่ได้วัด
    - **MCP:** เครื่องมือ `get_baseline`, `capture_baseline`, `record_metric_observation`, `list_metric_observations`, `get_progress_report` และ prompt `baseline_report`, `progress_report` ให้ Claude chat เขียนร่างรายงานภาษาไทยจากตัวเลขของ server เท่านั้น
  - **ยังขาด:** ส่งรายงานอัตโนมัติตรงเวลา (DoD "ส่งตรงเวลา 100%"), แจ้งเตือนไป LINE/อีเมล, ปฏิทินวันหยุด และหน้ารายงานความคืบหน้าใน Ops Console/Client Portal

### 8.3 Conversation Engine

- **เป้าหมาย:** เปลี่ยนแชตเป็นการจองตลอด 24 ชั่วโมงโดยไม่เพิ่มแอดมิน
- **Autonomy:** L2 แล้วขึ้น L3 สำหรับคำถามทั่วไป
- **DoD v1:** ความถูกต้อง ≥ 95%, ข้อมูลแต่งขึ้นและคำกล่าวอ้างทางการแพทย์ = 0, handoff 100%, p95 < 6 วินาที
- **LINE lifecycle (ดึงขึ้นมาจาก CRM / Retention ข้อ 8.9 เพราะรายได้ของลูกค้า #1 มาจากการจองซ้ำและแพ็กเกจ):**
  - **แบ่งกลุ่ม:** tag จากพฤติกรรมจริงใน Booking Engine (จองแล้ว, มาครบ N ครั้ง, ลูกค้าองค์กร)
  - **ข้อความตามลำดับ:** ต้อนรับวันที่ 1/3/7, ชวนกลับเมื่อหายไป N วัน, เตือนก่อนแพ็กเกจหรือ voucher หมดอายุ, rich menu แยกตามกลุ่ม
  - **กติกา:** เพดานความถี่ต่อคน, ส่งเฉพาะคนที่ยินยอมรับข้อความ, ทุกข้อความผ่าน claims checker
- **KPI:** อัตราแชตที่เป็นการจอง, เวลาตอบ, อัตรา handoff, ความพึงพอใจ, อัตราจองซ้ำจากข้อความ lifecycle และอัตรา block

### 8.4 Booking Engine

- **เป้าหมาย:** จองได้ถูกต้อง ไม่ซ้อน และเตือนนัดอัตโนมัติ
- **ขอบเขต v1:** บริการ, ผู้ให้บริการ, วันว่าง, พื้นที่และเวลาเดินทาง, การจอง เลื่อน และยกเลิก, มัดจำผ่าน hosted payment page (เมื่อ C9 พร้อม) และนโยบายยกเลิก
- **DoD v1:** การจองซ้อน = 0 (บังคับด้วย exclusion constraint ใน DB และ property-based test), ที่อยู่ลูกค้าเข้ารหัส และเข้าถึงได้เฉพาะผู้ที่ได้รับมอบหมาย
- **Event ที่ engine อื่นใช้ (ผ่าน outbox):** จอง, จ่ายมัดจำ, มาใช้บริการ, ยกเลิก → ส่ง conversion กลับไปแพลตฟอร์มโฆษณา (ข้อ 8.10), กระตุ้นการขอรีวิว (ข้อ 8.6) และ LINE lifecycle (ข้อ 8.3)
- **KPI:** อัตราการเข้าใช้บริการตามนัด, อัตราจองซ้ำ และอัตราการใช้ความจุ
- **สถานะ v1 (2026-12-02, ADR 0032):**
  - `modules/booking` + schema `booking` (migration 0019): บริการ (ราคาเป็นสตางค์), ผู้ให้บริการและบริการที่ทำได้, พื้นที่ให้บริการ (เวลาเดินทางต่อพื้นที่ กันไว้ทั้งก่อนและหลัง session), เวลาทำงานรายสัปดาห์ (เวลาไทย), วันหยุด, นโยบายยกเลิกต่อแบรนด์ (ค่าเริ่มต้น 24 ชั่วโมง)
  - **การจองซ้อน = 0:** exclusion constraint (btree_gist) บน `(tenant_id, provider_id, ช่วงเวลาที่ผู้ให้บริการถูกจอง)` สำหรับการจองที่ยังไม่ยกเลิก + property-based test ว่าคำขอที่แย่งกันไม่ทำให้ซ้อน และตัวคำนวณเวลาว่างไม่เสนอเวลาที่ซ้อน; ชนกันได้ 409
  - **ข้อมูลลูกค้า:** ชื่อ เบอร์ LINE ID และที่อยู่ เข้ารหัส AES-256-GCM ใน API (key `BOOKING_DATA_KEYS`), ค้นด้วยเบอร์ผ่าน HMAC, เปิดดูได้เฉพาะสิทธิ์ `booking.customer.read` (ops, client admin, agency owner) และทุกครั้งที่เปิดถูกบันทึกใน audit; MCP ไม่เห็นข้อมูลลูกค้า
  - ยืนยันการจองต้องมีลูกค้าก่อน (บังคับใน DB), คำขอจากแชตเป็น `requested` เสมอ คนยืนยันใน Console (L2)
  - Event ผ่าน outbox (เฉพาะ id): `booking.requested/confirmed/rescheduled/cancelled/completed/no_show` และ `booking.reminder_due` (24 ชม. และ 2 ชม. ก่อนนัด บันทึกโดย Temporal schedule ทุก 5 นาที) รอ Conversation Engine มาส่ง LINE
  - Console แท็บ "การจอง" (รายการวัน/สัปดาห์, จัดการบริการ ผู้ให้บริการ พื้นที่ เวลาทำงาน วันหยุด และฟอร์มจองใหม่ที่แสดงเวลาว่าง) และ MCP: `list_booking_services`, `find_available_slots`, `list_bookings`, `create_booking_request`
  - **ยังไม่ทำ:** มัดจำและค่าปรับยกเลิกช้า (รอ C9), เวลาเดินทางแบบพื้นที่ต่อพื้นที่, รวมลูกค้าซ้ำ, งานลบข้อมูลลูกค้าตาม retention, ส่งเตือนนัดผ่าน LINE (Conversation Engine)

### 8.5 Content Engine

- **เป้าหมาย:** ผลิตคอนเทนต์ปริมาณระดับเอเจนซี่ใหญ่ จากของจริงของแบรนด์
- **Pipeline:** นำเข้า footage → ตัดคลิป → คำบรรยาย → ข้อความ → claims check → อนุมัติ → เผยแพร่ → ผลลัพธ์กลับเข้า Brand Brain
- **Autonomy:** L1
- **KPI:** จำนวนชิ้นต่อสัปดาห์, อัตราผ่านการอนุมัติ, engagement และจำนวนการจองที่มาจากคอนเทนต์
- **สถานะ v1 (2026-12-02, ADR 0037):**
  - `modules/content` + schema `content` (migration 0022): ชิ้นงานต่อแบรนด์ (รูปแบบ 7 แบบ, ช่องทาง 7 ช่อง, B2C/B2B, ไทย/อังกฤษ, เนื้อหา Markdown จำกัดความยาวตามรูปแบบ, แฮชแท็ก, บันทึกและลิงก์สื่อ https) และผลลัพธ์ต่อชิ้น (reach, engagement, คลิก, การจองที่มาจากโพสต์)
  - วงจรสถานะเป็น state machine ใน domain พร้อม property test: ไอเดีย → ร่าง → รอตรวจ → อนุมัติ/ขอแก้ → ตั้งเวลา → เผยแพร่ (บันทึกเองพร้อมลิงก์จริง) → คลัง; แก้คำได้เฉพาะก่อนส่งตรวจ งานที่อนุมัติแล้วต้อง "นำกลับมาแก้ไข" และส่งตรวจใหม่
  - **ตรวจคำต้องห้ามก่อนส่งตรวจ:** เทียบกับ `prohibitedClaims` และ `avoidTerms` ของโปรไฟล์ที่อนุมัติ ปรับรูปข้อความไทย/อังกฤษ (ตัดอักขระล่องหน, ช่องว่างระหว่างอักษรไทย, ำ ที่พิมพ์เป็น ํ+า, แ ที่พิมพ์เป็น เเ) บันทึกคำ ตำแหน่ง และข้อความกำกับที่ขาด ไม่บล็อกการส่งแต่ผู้ตรวจเห็นไฮไลต์ในเนื้อหา; คำที่อยู่ในข้อความกำกับที่แบรนด์บังคับไม่นับ; ไม่มีโปรไฟล์ที่อนุมัติ = ส่งตรวจไม่ได้
  - **อนุมัติ:** ส่งตรวจเปิด approval request ชนิด `content.review` ใน transaction เดียวกับชิ้นงาน อนุมัติหรือขอแก้ (ต้องมีความเห็น) ที่หน้าคอนเทนต์เท่านั้น คิวอนุมัติกลางลิงก์มาที่ชิ้นงาน; audit ทุกการเปลี่ยนสถานะ (ไม่เก็บเนื้อหา) และ outbox `content.submitted`, `content.approved`, `content.published` (เฉพาะ id)
  - สิทธิ์ใหม่ `content.read` (ทุก role), `content.write` (ผู้เขียนเนื้อหาแบรนด์), `content.approve` (ฝั่ง Creative Director และฝั่งลูกค้า เหมือนผู้อนุมัติโปรไฟล์)
  - API 17 route, Console แท็บ "คอนเทนต์" (บอร์ดตามสถานะ, ปฏิทินสัปดาห์/เดือน, หน้าแก้ไขพร้อมไฮไลต์คำต้องห้าม, ตรวจ/อนุมัติ, ตั้งเวลา, บันทึกการเผยแพร่และผลลัพธ์) และ MCP 8 เครื่องมือ + prompt `content_plan_week`, `write_post` (อนุมัติและบันทึกการเผยแพร่ทำใน Console เท่านั้น)
  - ยังไม่ทำ: โพสต์อัตโนมัติ (รอสิทธิ์เพจ/บัญชี), ตัดต่อ footage, ดึงผลลัพธ์อัตโนมัติจากแพลตฟอร์ม และการบังคับให้ผู้อนุมัติเป็นคนละคนกับผู้ส่ง
  - **คลังสื่อและการผลิตภาพ/วิดีโอ (2026-12-17, ADR 0053):** `content.media_assets` + `content.item_media` (migration 0058) เก็บไฟล์คู่กับโพสต์; อัปโหลดจากหน้าโพสต์ หรือให้แชตทำใน Canva แล้วนำเข้าด้วย `import_content_media` (prompt `produce_media`); ไฟล์ถูกล็อกพร้อมถ้อยคำเมื่อส่งตรวจ คนอนุมัติเห็นไฟล์จริง; ไฟล์ที่สร้างด้วย AI ติดป้ายเสมอ ยังไม่ทำ: ตัดคลิปจากฟุตเทจจริง
  - **โพสต์อัตโนมัติไป Facebook/Instagram (2026-12-17, ADR 0053 §4):** `content.channel_accounts` + `content.publications` (migration 0059); worker ดูทุก 5 นาที โพสต์เฉพาะแคปชั่นที่คนอนุมัติและตั้งเวลาแล้ว บนเพจที่คนเปิดโพสต์อัตโนมัติ; ไม่โพสต์ซ้ำเอง ถ้าไม่แน่ใจว่าขึ้นหรือยังจะให้คนเปิดเพจดู; หน้า "โพสต์อัตโนมัติ" ในคอนโซล ยังไม่ได้ทดสอบกับเพจจริง: รอสิทธิ์โพสต์จาก Meta (deploy ขึ้น stage 0 แล้ว 2026-12-17; `MEDIA_LINK_KEY` สร้างเองตอน deploy)
  - **รสนิยมของสื่อและคนตรวจที่แยกจากคนทำ (2026-12-17, ADR 0054):** มาตรฐานงานภาพและเพลงอยู่ใน `apps/mcp/src/media-taste.ts`; prompt `review_media` ให้ agent อีกตัวให้คะแนน 7 ด้าน; `content.media_reviews` (migration 0060) และเซิร์ฟเวอร์ไม่รับส่งตรวจถ้างานออกแบบ ภาพ AI หรือวิดีโอยังไม่ผ่าน; คลิปที่มีเสียงต้องมีคนฟังก่อน ถัดไป: คลังเพลงที่ระบบหาและวัดจังหวะเอง เพื่อไม่ต้องใช้คนฟัง
  - **ชุดไฟล์และอนุมัติสองชั้น (2026-12-17, ADR 0055):** หนึ่งชิ้นงาน = หนึ่งชุด (`media_set`: คลิป ฟีด สตอรี แคปชั่น); ทีมตรวจก่อนแล้วจึงส่งให้ลูกค้าอนุมัติในพอร์ทัล; ลูกค้าไม่เห็นงานที่ทีมยังไม่ปล่อย; แชตส่งไฟล์เข้าได้ด้วยที่อยู่แบบมีลายเซ็น (`create_media_upload`); งานที่อนุมัติแล้วดาวน์โหลดเป็น ZIP (migrations 0061–0063)
  - **คอนโซล 6 เมนูและเครื่องมือรายแบรนด์ (2026-12-17, ADR 0056):** 18 แท็บเหลือ 6 เมนู (หน้าหลัก คอนเทนต์ รีวิวและ Google ผลลัพธ์ ข้อมูลแบรนด์ ตั้งค่า); การจอง ลูกค้าองค์กร โฆษณา เปิดเป็นรายแบรนด์ที่หน้าตั้งค่า ปิดแล้วข้อมูลยังอยู่ครบ; API นับโควตาคำขอเป็นรายคน (ADR 0007 amendment) เพราะเดิมทุกคนใช้โควตาร่วมกัน; ทดสอบเดินงานจริงในเครื่องด้วยชุดไฟล์จริง 6 ชุด; ยังไม่ deploy รอคำสั่งผู้ก่อตั้ง
  - **คอนโซลหน้าตาใหม่ทั้งระบบ (2026-12-18, ADR 0057):** ผู้ก่อตั้งเลือกแบบ "ห้องฉาย" พื้นเข้มที่เปลี่ยนสีตามงานบนหน้า งานเป็นแถวโปสเตอร์ใหญ่ ชิ้นกลางเล่นคลิปเอง เมนู 6 ข้ออยู่แถบด้านล่าง ตัดสินใจด้วยสองปุ่ม (ผ่าน / ขอให้แก้) ใช้เหมือนกันทั้งหน้าทีมและหน้าลูกค้า ตอนพิมพ์ยังเป็นพื้นขาว หน้าคิวอนุมัติบอกชื่องานและแบรนด์แทนข้อมูลดิบ ยังไม่ deploy
  - **สั่งผลิตจากหน้าระบบแล้ว Claude รับไปทำ (2026-12-18, ADR 0062):** หน้าสั่งผลิตไม่มีช่องกรอก คนกด "คิดคอนเทนต์ใหม่" Claude ดูผลโพสต์เก่าจาก Meta และ Google สำรวจตลาด แล้วส่งไอเดียกลับมาครบทุกกลุ่มลูกค้า คนเลือกหลายชิ้นแล้วสั่งทำ; หน้าระบบบอกว่า Claude กำลังทำอะไรและติดอะไร; Claude หยุดที่รอทีมตรวจเสมอ ไม่ส่งลูกค้าและไม่โพสต์เอง; ตัวเช็กคิวทุก 30 นาทีบนเครื่องของผู้ก่อตั้งเปิดใช้ได้หลัง deploy
  - **คำสั่งผลิตพาวิธีทำมาครบ (2026-12-18, ADR 0063):** Claude ตัวใหม่ที่ไม่มีทักษะหรือกฎอะไรในเครื่อง มีแค่ MCP ก็ทำงานระดับเดียวกับ brand set ได้ ทุกคำสั่งแนบขั้นตอน กฎ มาตรฐานของแบรนด์ และลิงก์ดาวน์โหลด "ห้องทำงาน" (`modules/studio/kit` + `content.workshop_files`, migration 0069); ส่งตรวจไม่ได้ถ้าไม่มีแผนงานหรือยังไม่มีคนอื่นตรวจ; ผู้ก่อตั้งยกเลิกหลัก "ทุกชิ้นต้องเป็นคนละโลก" (2026-12-18): ทุกชิ้นใช้หน้าตาของแบรนด์ได้เหมือนกัน ระบบเลิกเทียบหน้าตากับงานเดิม แต่ยังกันเนื้อหาหรือข้อเสนอซ้ำงานเดิม
  - **ชิ้นจากแม่แบบทำเร็วขึ้น (2026-12-19, ADR 0063 แก้ไขเพิ่ม):** ชิ้นที่ใช้แม่แบบที่ผู้ก่อตั้งอนุมัติ ทำด้วยคำสั่งเดียว `engine/make.mjs` (เติมคำ ตรวจ ทำภาพ ทำคลิป เลือกไฟล์ส่ง จัดให้ผู้ตรวจ); worker ไม่ต้องอ่านคู่มือทั้งหมด; ผู้ตรวจตัดสินแค่คำ เพราะภาพและตำแหน่งภาพเป็นของผู้ก่อตั้งแล้ว (ตำแหน่งภาพล็อกในแม่แบบ); คลิปเรนเดอร์หลาย Chrome พร้อมกัน; เครื่องเก็บไฟล์ห้องทำงานไว้ ดาวน์โหลดแค่ที่เปลี่ยน (`POST /v1/public/workshop/:ticket`, `engine/fetch.mjs`) ยังไม่ deploy
  - **เลือกได้ว่าเริ่มจากแม่แบบหรือสร้างใหม่ (2026-12-19 ผู้ก่อตั้งสั่ง):** หน้าสั่งทำชิ้นงานมีตัวเลือก "เริ่มจาก" ข้างสไตล์: "แม่แบบ" (ค่าเริ่มต้น, ถ้าไม่มีแม่แบบที่เข้ากัน Claude สร้างใหม่ในสไตล์เดียวกัน ไม่ปฏิเสธงาน) หรือ "สร้างใหม่ทั้งหมด"; เก็บใน `content.production_jobs.basis` (migration 0073/0074), สั่งซ้ำใช้ค่าเดิม, `take_production_job` ส่ง `basis` ให้ Claude และแผนต้องบอกว่าใช้แม่แบบไหนหรือ "new: เหตุผล"; ยังไม่ deploy
  - **สั่งทำได้ครบ 9 สไตล์ (2026-12-19 ผู้ก่อตั้งเลือกทั้ง 8 สไตล์ใหม่):** สไตล์ใหม่ 8 แบบ (Doodle Room, Cover Story, Swatch Deck, Photo Pinboard, Grid Reveal, Type Beat, Chat Bubble, Film Strip) สร้างเป็นโลกของ engine แล้ว และสั่งได้ทั้งจาก API, ตัวเลือกสไตล์ในคอนโซล และ MCP; `take_production_job` ส่ง `world` ของสไตล์ให้ Claude และขั้นตอนมีตารางสไตล์ → world ครบทั้ง 9; ไม่มี migration ใหม่ (ฐานข้อมูลตรวจแค่รูปแบบชื่อสไตล์); ยังไม่ deploy
- ตัดผู้ตรวจ AI ออก (2026-12-19 ผู้ก่อตั้งสั่ง): ส่งงานให้ทีมได้โดยไม่ต้องมีผลตรวจ คนในทีมยังต้องฟังเสียงคลิปก่อนลูกค้าเห็น ดู ADR 0054 ส่วนแก้ไข 19 ธ.ค.
- กันดิสก์เต็ม (2026-12-19): งานไม่เริ่มถ้าดิสก์ว่างต่ำกว่า 15 GB, Chrome ที่ใช้ render ปิดเสมอแม้งานถูกหยุดกลางทาง และปิดตัวที่ค้างจากรอบก่อน, worker ลบโฟลเดอร์ของตัวเองเมื่องานจบ ไฟล์ห้องทำงานเป็นสำเนาแบบ clone ของ cache จึงแทบไม่กินพื้นที่
- เบราว์เซอร์สำหรับทำภาพและคลิปแยกจาก Chrome ที่ผู้ก่อตั้งใช้ (2026-12-19 ผู้ก่อตั้งอนุมัติให้ดาวน์โหลด): Chrome for Testing 159.0.8154.112 ล็อกรุ่น ไม่อัปเดตเอง เก็บใน cache, `engine/setup.mjs` โหลดเองบนเครื่องใหม่และเทียบ hash ของ Google; ภาพที่ได้เหมือน Chrome เดิม (14 ภาพ ต่างกันไม่เกิน 1 ระดับสี)
- กดสั่งแล้ว Claude เริ่มทันที (2026-12-19, ADR 0066 แทนการเช็กทุกครึ่งชั่วโมงใน ADR 0062 §2): ตัวช่วยบนเครื่องที่มี Claude (`apps/production-helper`, เปิดเองตอนล็อกอิน) รอคำสั่งจากเซิร์ฟเวอร์แบบค้างสาย เจองานแล้วเปิด Claude Code ทำทันที ไม่เกิน 2 งานพร้อมกัน, คอนโซลบอกว่าเครื่องเปิดอยู่ไหม ลำดับคิว และดิสก์ใกล้เต็ม; ยังไม่ deploy
- ทีมจัดการคลังของแบรนด์เองในคอนโซล (2026-12-20, ADR 0067 ผู้ก่อตั้งขอ): หน้า "คลังรูปและวิดีโอ" ดู เพิ่ม ลบ รูปพร้อมใช้ ข้อมูลดิบ และเพลง (ไฟล์ใหม่เข้าข้อมูลดิบก่อน ระบุที่มา ลบแล้วบอกว่าชิ้นไหนใช้อยู่) และหน้า "แม่แบบ" ปิดหรือเปิดแต่ละแม่แบบ (ย้ายไป `templates-off/` ไม่ลบ); ยังไม่ deploy
- Claude บน Mac ลงชื่อเข้าด้วยกุญแจของเครื่องเอง (2026-12-20, ADR 0069 ผู้ก่อตั้งอนุมัติ): ไม่หลุดเมื่อว่างเกิน 30 นาทีอีก ใช้ได้เฉพาะงานในคิวของ workspace ที่เชื่อมไว้ ทำแทนคนที่เชื่อมเครื่อง ยกเลิกเครื่องในคอนโซลแล้วหยุดทันที กุญแจอยู่ใน Keychain เท่านั้น ไม่แตะการตั้งค่าลงชื่อของคน; ยังไม่ deploy
- สั่งคิดไอเดียเองทุกสัปดาห์ (2027-01-01, ADR 0082): เปิดเป็นรายแบรนด์ ค่าเริ่มต้นคือปิด; แบรนด์ที่เปิดไว้ ระบบสั่งคิดไอเดียให้ทุกวันจันทร์ 08:00 เหมือนคนกดปุ่ม ไม่เกินสัปดาห์ละครั้ง คนยังเป็นคนเลือกไอเดีย; เปิดปิดได้ทาง API และแชต (`set_weekly_ideas`) ปุ่มในคอนโซลทำทีหลัง; ยังไม่ deploy และยังไม่เปิดให้แบรนด์ไหน
- ตัวเชื่อมสำหรับบอตของลูกค้า (2027-01-02, ADR 0083): บอตอย่าง Grok Bot ต่อเข้า `mcp.agency.how.co.th/bot` ด้วยกุญแจ ส่งโพสต์ที่ชอบ รับคำถามจากทีม และส่งคำตอบกลับได้ อย่างอื่นทำไม่ได้; กุญแจเดิมยังส่งลิงก์ได้อย่างเดียว; ยังไม่ได้ลองกับ Grok จริง
- Claude ดูโพสต์ Instagram เองผ่านช่องทางของ Meta (2027-01-02, ADR 0084): เห็นคำ ตัวเลข และภาพทุกสไลด์ของบัญชีธุรกิจ/ครีเอเตอร์ แล้วค้นต่อและเทียบกับผลโพสต์ของแบรนด์ก่อนสรุป; ไม่เปิดหน้าเว็บ Instagram; ข้อมูลโพสต์ล้างใน 1 ชั่วโมง; บัญชีส่วนตัวกับ Facebook ยังเรียนจากคำอธิบาย
- ค้นคว้าให้ลึกและไม่ทำซ้ำ (2027-01-03, ADR 0084 แก้เพิ่ม): เรื่องหนึ่งเปิดอ่านเต็มอย่างน้อย 5 หน้า เป็นไทยอย่างน้อย 2 หน้า ผลค้นหาย่อไม่นับเป็นแหล่ง; เทียบกับงานที่มีอยู่รวมที่เก็บเข้าคลังก่อนเสนอไอเดียทุกครั้ง; ใช้ทั้งตอนเรียนจากโพสต์ คิดไอเดีย ค้นเทรนด์ และวางแผนสัปดาห์
- รหัสผ่านขั้นต่ำกลับเป็น 8 ตัว (2026-12-20, ADR 0070 ผู้ก่อตั้งสั่ง): ADR 0061 เคยขยับเป็น 15 ตอนเลิกใช้โค้ด; ผู้ก่อตั้งรับทราบความเสี่ยงแล้วให้ลดเป็น 8; มีผลบนระบบจริงเมื่อสั่ง deploy
- ลบบัญชีสมาชิก (แยกจาก "นำออก") และให้แอดมินรีเซ็ตรหัสผ่าน (2026-12-20, ADR 0072 ผู้ก่อตั้งขอ): ปุ่ม "ลบบัญชี" ลบบัญชีล็อกอินและล้างข้อมูลคนนั้นในระบบ (แถวยังอยู่เพื่อประวัติ) ทำได้เมื่อเขาอยู่ workspace นี้ที่เดียว อีเมลเชิญใหม่เป็นบัญชีใหม่ได้; ปุ่ม "ตั้งรหัสผ่านใหม่" ให้รหัสชั่วคราวครั้งเดียว บังคับตั้งใหม่ และออกจากระบบทุกเครื่อง; ยังไม่ deploy
- พิมพ์ข้อความถึง Claude ตอนสั่งผลิต/สั่งอีกครั้ง (2026-12-20, ADR 0073 ผู้ก่อตั้งขอ): ช่อง "บอก Claude เพิ่มเติม (ไม่บังคับ)" ไม่เกิน 600 ตัวอักษร Claude อ่านก่อนเริ่มและทำภายใต้กฎเดิมทุกข้อ หน้าชิ้นงานโชว์ข้อความที่ทีมบอก; ยังไม่ deploy
- ทางกลับ/ไปหน้าอื่นทุกหน้า และปุ่มก่อนหน้า/ถัดไประหว่างชิ้นงาน (2026-12-20 ผู้ก่อตั้งขอ): ปุ่ม "กลับ" แบบมีคำและลูกศรบนหน้ารายละเอียดที่ขาด (pipeline, โปรไฟล์) และหน้าสมาชิกของทีม/ลูกค้า; พอร์ทัลลูกค้ามีปุ่ม "หน้าหลัก" บนหัวหน้าเสมอ; หน้า error มีปุ่มกลับหน้าหลัก; หน้าชิ้นงานของทีมมี ก่อนหน้า/ถัดไป ในกลุ่มชิ้นที่ขั้นเดียวกัน (ลูกศรซ้าย-ขวาบนคีย์บอร์ดด้วย) มีเทสต์กันหน้าใหม่ไม่ให้ไม่มีทางออก; ยังไม่ deploy
  - **คนงานเสนอกฎ ทีมรับเข้าเมื่อพิสูจน์แล้ว (2026-12-19, ADR 0064):** คนงานไม่เขียนกฎหรือบรรทัดใน STANDARD.md เอง แค่เสนอในบันทึกงาน; กฎทุกข้อต้องบอกที่มา (ผู้ก่อตั้ง ผู้ตรวจอิสระ หรืองานวิจัย) และต้องผ่าน `film.mjs all --audit` (ไม่ตีตกชิ้นที่ทำเครื่องหมาย good); retouch วัดว่าผิวยังมีเส้นเหลือไหม ต่ำกว่า 0.9 หยุด (WAXY) และไม่ยอมทำถ้าไม่ระบุเล็บ; ด่านซ้ำปล่อยงานโชว์เล็บที่ไม่มีข้อเสนอ (NO OFFER) ผลตรวจครั้งแรก: 19 กฎ ผิด 0 จับได้ 8 ยังไม่เคยจับ 11 ก่อนขึ้นเซิร์ฟเวอร์จริงควรใส่ที่มาให้กฎของแบรนด์บนนั้น
  - **แบรนด์ที่ล็อกลุคแล้วต้องตัดจากฉากเดิม และคนตรวจตอบใช่/ไม่ใช่ (2026-12-19, ADR 0065):** ถ้า brand.json มี look.scenes งานต้องเป็น world "cut" เท่านั้น แผนเหลือใบตัดใบเดียว ไม่ต้องเสนอสามแนว; คนตรวจตอบ 18 ข้อแบบใช่/ไม่ใช่ ผ่านเมื่อใช่ทุกข้อ แต่ละ "ไม่ใช่" คือสิ่งที่ต้องแก้; งานที่ทีมปัดตก (refused) ไม่นับในด่านซ้ำ ผลเทียบคนตรวจ 6 ชุด: งานที่เคยถูกปัดตก 4 ชิ้นตกหมดตรงกับที่เคยติ; แก้เครื่องที่พบระหว่างนั้น: กล่องสีเดียวกับพื้นหลัง เฟรมพื้นเปล่าตอนเปลี่ยนหน้า และภาพดอกไม้ที่ขอบขาด

#### 8.5.1 Growth Content Loop: เทรนด์ → คอนเทนต์ที่วัด lead ได้ → บทเรียนที่ตรวจด้วยข้อมูล (ADR 0040, สร้างแล้ว 2026-12-03)

- **เป้าหมาย:** ให้ Claude เป็น content creator ที่ดึง lead ตาม D14 (`line_add`, `booking_request`, `b2b_quote`) จากเทรนด์ที่กำลังขึ้นและผลงานจริงของแบรนด์ โดยนโยบายการเรียนรู้และความสดของความรู้ยึด ADR 0041 (ข้อ 8.5.2)
- **โครงสร้าง:** `modules/growth` + schema `growth` (migration 0026): `settings`, `trend_signals`, `trend_observations`, `trend_state_changes` (append-only), `lessons`; และเพิ่มใน `content.items` ฟิลด์ brief (`goal`, `hook`, `hook_type`, `trend_signal_ids` ≤ 5, `variant_group`/`variant_label`) กับตาราง `content.item_reviews` (รอบการตรวจ) ทุกตาราง FORCE RLS ไม่มีสิทธิ์ DELETE
- **Trend radar:**
  - สัญญาณต่อแบรนด์: หัวข้อ, สรุปด้วยคำของเรา, ประเภทแหล่งจากรายการปิด, URL https ที่อ้างอิง, ตัวเลขสั้น (≤ 200 ตัวอักษร), วันที่เห็น, offer/กลุ่มเป้าหมายที่ต้องมีอยู่ในโปรไฟล์ที่อนุมัติ และสถานะ (`new`/`used`/`dismissed`); ข้อความที่มีข้อมูลส่วนบุคคลถูกปฏิเสธ
  - บันทึกหัวข้อเดิมซ้ำ = เพิ่มการพบเห็น (วันละครั้ง) ไม่สร้างซ้ำ
  - งาน Temporal ทุกวัน 09:30 คำนวณคำค้น Search Console ที่กำลังขึ้น: 7 วันล่าสุดเทียบค่าเฉลี่ยรายสัปดาห์ของ 28 วันก่อนหน้า ต้องมี ≥ 30 impressions และเป็นคำใหม่ หรือโต ≥ 50% และ ≥ 15 impressions; เขียนแบบ idempotent
  - momentum 0–100 และสถานะ ขึ้น → พีค → ขาลง → หมดกระแส พร้อมประวัติ เกณฑ์เขียนเป็นค่าคงที่ (`MOMENTUM_RULE`, `TREND_STATE_RULE`, `RISING_RULE`)
- **Brief และการวัด lead:**
  - ลิงก์ UTM ต่อชิ้นจากหน้า landing ที่แบรนด์ตั้งต่อเป้าหมาย: https เท่านั้น สร้างลิงก์ตรงไม่ redirect (ไม่มี open redirect), `utm_campaign=ct-<12 hex>`; ชิ้นงานบนเว็บของแบรนด์ไม่ใส่ UTM
  - lead อัตโนมัติจาก GA4 (แคมเปญตรงรหัส) + Meta (ชื่อแคมเปญมีรหัส) นับ 30 วันจากวันเผยแพร่ คำนวณตอนอ่าน และแสดงแยกจากตัวเลขที่คนกรอก
- **Learning loop:**
  - บทเรียน: ประโยคเดียว, หลักฐาน (id ชิ้นงาน + ตัวเลข), ขอบเขต, ช่วงหลักฐาน และ `last_confirmed_at`; สถานะ `proposed → approved / rejected / stale / retired`
  - เซิร์ฟเวอร์ตรวจทุกข้อเสนอกับผลจริง (ถ่วงน้ำหนักตามความใหม่, ≥ 3 ชิ้นต่อฝั่ง, ต่างกัน ≥ 20%) ข้อมูลไม่พอหรือไม่สนับสนุนจะถูกปฏิเสธ; ห้ามเปลี่ยนตัวตนแบรนด์
  - อนุมัติผ่าน approvals ชนิด `growth.lesson` (อยู่ใน `moduleDecidedKinds`) ด้วยสิทธิ์ `content.approve`
  - ตรวจซ้ำทุกวันจันทร์ 10:00 ย้อนหลัง 8 สัปดาห์: ไม่จริงแล้วหรือไม่มีหลักฐานใหม่ 8 สัปดาห์ → `stale` และเปิดคำขอปลดทันที
  - half-life 6 สัปดาห์ (ตั้งได้ต่อแบรนด์ 1–52) และ fatigue ของ hook/รูปแบบ/หัวข้อ (4 สัปดาห์ล่าสุด ≤ ครึ่งหนึ่งของ baseline 12 สัปดาห์ ขั้นต่ำ 3 ชิ้นต่อฝั่ง)
  - Scorecard: อัตราผ่านรอบแรก, รอบแก้ต่อชิ้น, เวลาจนอนุมัติ, lead ต่อชิ้น/รูปแบบ/ช่องทาง/hook, ผู้ชนะ A/B ในช่วงเวลาเดียวกัน (≥ 100 sessions ต่อ variant, ≥ 10 lead, z ≥ 1.96) และแนวโน้มรายสัปดาห์
- **API, สิทธิ์ และหน้าจอ:** สิทธิ์ใหม่ `growth.read` (ทุก role ที่อ่านคอนเทนต์ได้) และ `growth.write` (ผู้เขียนคอนเทนต์ + performance); API 11 route ใต้ `/v1/tenants/:t/brands/:b/growth/...`; problem document ส่ง `details.reason` สำหรับ error ฝั่ง client เพื่อให้ chat อธิบายเหตุผลได้; Console แท็บ "เติบโต" (บอร์ดเทรนด์, scorecard, อนุมัติ playbook, ตั้งค่า) และลิงก์ติดตามในหน้าชิ้นงาน
- **MCP:** เครื่องมือ `list_trends`, `record_trend_signal`, `get_growth_scorecard` (รายการ "ได้ผลตอนนี้" และ "หยุดได้ผลแล้ว" พร้อมวันที่), `list_playbook` (แยกบทเรียนที่ใช้ได้กับที่ stale), `propose_lesson`, `propose_lesson_retirement`; เครื่องมือคอนเทนต์รับ/คืน brief และลิงก์ติดตาม; prompt ใหม่ `trend_research` (กติกา D13), `content_creator`, `review_growth` และปรับ `content_plan_week`, `write_post` ให้เริ่มจากบทบาท content creator ที่ต้องเพิ่ม lead
- **ยังไม่ทำ (ระยะ B):**
  - ตัวเก็บ YouTube ข้าง Search Console เมื่อได้ YouTube Data API key และ quota (C12)
  - Meta Ad Library (API ในไทยครอบคลุมเฉพาะโฆษณาการเมือง **TO VERIFY**) ระหว่างนี้ chat อ่านหน้าสาธารณะทีละหน้า
  - TikTok (ไม่มี research API สำหรับเอเจนซี่ ใช้หน้าสาธารณะของ Creative Center)
  - ระดับ 1 ของข้อ 8.5.2 ที่เหลือ: retrieval โพสต์ที่ชนะเข้า prompt และ bandit เลือกรูปแบบ/hook (ต่อยอดจาก attribution และ decay ของโมดูลนี้)
  - ระดับ 2 (โมเดลทำนาย lead ที่มี data gate) และ golden set จากชิ้นงานจริงสำหรับเทียบ prompt

#### 8.5.2 Content creator ที่เก่งขึ้นเรื่อยๆ (ADR 0041, ตกลงกับ Founder 2026-12-02; ระดับ 1 สร้างแล้ว 2026-12-03, ADR 0043)

- **เป้าหมาย:** ให้ Claude ที่ทำงานผ่าน Agency OS เป็น content creator ของแบรนด์ที่ดึง lead (เพิ่มเพื่อน LINE, ขอจอง, ขอใบเสนอราคา ตาม D14) ได้มากขึ้นทุกสัปดาห์ จากผลงานจริง ไม่เดา
- **หลัก:** ไม่ fine-tune Claude (ทำไม่ได้และข้อมูลน้อยเกินไป) ให้ระบบรอบตัว Claude เป็นตัวเรียนรู้ คือสิ่งที่ Claude อ่านก่อนเขียนดีขึ้นทุกสัปดาห์ และมีโมเดลสถิติของเราเองช่วยคัดเลือก ส่วนการเขียนเป็นของ Claude และการอนุมัติเป็นของคน
- **ระดับ 1 ✅ (สร้างแล้ว 2026-12-03, ADR 0043):**
  - ดึงโพสต์ที่ชนะจริงและหัวข้อใกล้เคียงมาเป็นตัวอย่างก่อนเขียน (embedding ด้วย Voyage จัดอันดับด้วย lead ที่ให้น้ำหนักข้อมูลใหม่มากกว่า)
  - playbook บทเรียนที่คนอนุมัติ (ข้อ 8.5.1, ADR 0040)
  - multi-armed bandit (Thompson sampling) เลือก hook และรูปแบบที่จะใช้หรือทดลอง โดยเว้นอย่างน้อย 20% ไว้ลองของใหม่
  - ทุกการจัดอันดับแสดงขนาดตัวอย่าง ถ้ายังไม่พอให้บอกว่า "ข้อมูลยังไม่พอ"
  - สิ่งที่สร้าง: embedding ชิ้นที่เผยแพร่แล้ว (`content.item_embeddings`, migration 0027; ลบข้อมูลส่วนบุคคลก่อนส่ง Voyage, Temporal ทำเมื่อ `content.published` + เติมย้อนหลังทุกคืน 03:30, ไม่มี key = fail closed) → ตัวอย่างที่ได้ผล: 20 ชิ้นที่หัวข้อใกล้ที่สุด จัดอันดับด้วย 0.5·ความใกล้ + 0.4·ln(1+ลีดถ่วงความสด)/ln(1+สูงสุด) + 0.1·ตรง brief, ตัดชิ้นที่ fatigue/เทรนด์หมดกระแส (ยกเว้นขอ comeback), ต่ำกว่า 10 ชิ้นที่วัดผลได้ = "ข้อมูลยังไม่พอ"; bandit: Thompson sampling แบบลดน้ำหนักตาม half-life ต่อรูปแบบและประเภทฮุก, ≥ 20% ของช่องเป็นการลองของใหม่ (ข้อมูล < 3), นับชิ้นเมื่อครบ 7 วัน, ต่ำกว่า 10 ชิ้น = "ข้อมูลยังไม่พอ", seed ต่อแบรนด์ต่อสัปดาห์
  - API `POST …/growth/examples`, `GET …/growth/recommendations` (`growth.read`), Console การ์ด "แนวทางสัปดาห์นี้" และ "ตัวอย่างที่ได้ผล", MCP `find_winning_examples`, `recommend_next_tests` และ prompt ของ creator เรียกก่อนเขียนทุกครั้ง
- **ระดับ 2 (เปิดเมื่อข้อมูลถึงเกณฑ์):**
  - โมเดลทำนาย lead (gradient boosting หรือ logistic) ใน ML service แยก (Python ตาม ADR 0001) ฝึกใหม่ทุกสัปดาห์บน Temporal
  - ใช้จัดอันดับร่างหลายแบบให้คนเลือก ไม่โพสต์เองและไม่ตัดสินแทนคน
  - เปิดเมื่อมีโพสต์ที่วัด lead ได้ ≥ 150 ชิ้นใน ≥ 8 สัปดาห์ และชนะ baseline บนข้อมูลสัปดาห์ล่าสุดที่โมเดลไม่เคยเห็น (AUC ≥ 0.65 และ Brier/MAE ดีกว่า baseline)
  - ปิดตัวเองเมื่อความแม่น 4 สัปดาห์ล่าสุดต่ำกว่าเกณฑ์ ต้องเขียน ADR ของ service ก่อนเริ่มโค้ด
- **ระดับ 3 (พิสูจน์ผล):** scorecard รายสัปดาห์ (อัตราผ่านรอบแรก, จำนวนรอบแก้, lead ต่อโพสต์) เป็นตัวตัดสิน และ golden set จากงานจริงใช้เทียบ prompt ใหม่ก่อนใช้แทน prompt เดิม
- **ความสดของความรู้:**
  - ผลงานเก่าลดน้ำหนักครึ่งหนึ่งทุก 6 สัปดาห์
  - บทเรียนตรวจซ้ำทุกสัปดาห์ ถ้าไม่จริงหรือไม่มีหลักฐานใหม่ 8 สัปดาห์จะเป็น `stale` ให้คนปลด
  - เทรนด์มีสถานะ ขึ้น → พีค → ขาลง → หมดกระแส
  - จับ hook/รูปแบบ/หัวข้อที่คนเบื่อ
  - Claude ได้รายการ "ได้ผลตอนนี้" แยกจาก "เคยได้ผลแต่หมดแล้ว" พร้อมวันที่
- **กติกา:** คนอนุมัติก่อนเผยแพร่เสมอ, ห้ามเปลี่ยนตัวตนแบรนด์อัตโนมัติ, ยึด lead และยอดจองมากกว่ายอดไลก์, ข้อความจากภายนอกเป็นข้อมูลไม่ใช่คำสั่ง
- **เงื่อนไขที่ต้องมี:** ทุกโพสต์ต้องใช้ลิงก์ติดตาม (UTM) และบันทึกเผยแพร่ในระบบ ไม่อย่างนั้นระบบเรียนจากโพสต์นั้นไม่ได้
- **ลำดับงาน:** Growth Content Loop (ข้อ 8.5.1 ✅) → ระดับ 1 (retrieval + bandit ✅, ADR 0043) → ADR ของ ML service → ระดับ 2 เมื่อข้อมูลถึงเกณฑ์
- **KPI:** lead ต่อโพสต์ (ต้องขึ้นทุกเดือน), อัตราผ่านรอบแรก, จำนวนรอบแก้ต่อชิ้น และสัดส่วนบทเรียนที่ยังใช้ได้

#### 8.5.3 วิจัยกลุ่มลูกค้าและคอนเทนต์ตามกลุ่ม (2026-12-02)

- **เป้าหมาย:** รู้ว่าลูกค้าแต่ละกลุ่มเป็นใคร มีปัญหาอะไร พูดด้วยคำแบบไหน แล้วผลิตคอนเทนต์ให้ตรงกลุ่ม และวัดว่ากลุ่มไหนให้ lead จริง
- **หลักฐานที่ใช้ (ตามกติกา D13):**
  - **ของแบรนด์เอง:** คำค้น Search Console, GA4 แยกอายุ/เพศ/ภูมิภาค/อุปกรณ์ (ถ้าเปิด Google signals), Meta Ads แยกอายุ/เพศ/พื้นที่ (สิทธิ์อ่านที่มีอยู่), ข้อมูลการจอง และ ICP ฝั่ง B2B
  - **สาธารณะ:** รีวิว Google ของแบรนด์และคู่แข่ง, Pantip, คอมเมนต์ YouTube และ TikTok ในหมวดเดียวกัน และโฆษณาคู่แข่งใน Meta Ad Library โดย chat อ่านทีละหน้าและบันทึกแหล่งที่มา
- **Persona ที่มีหลักฐาน:** แต่ละกลุ่มมี pain point, สิ่งที่อยากได้, ข้อกังวล, คำที่ใช้จริง, ช่องทาง และจังหวะตัดสินใจ พร้อมลิงก์หลักฐานทุกข้อ และต้องมีคนยืนยันก่อนใช้
- **คอนเทนต์ตามกลุ่ม:** ชิ้นงานติดป้าย persona และ Claude เขียนด้วยภาษา, pain point และ CTA ของกลุ่มนั้น ลิงก์ติดตามแยกผลตามกลุ่ม scorecard แสดง lead ต่อกลุ่ม และ persona มีกติกาความสดของความรู้เหมือนบทเรียน (ADR 0041)
- **กติกา:**
  - สร้างจากข้อมูลรวมยอดหรือข้อความที่ไม่ระบุตัวตนเท่านั้น ไม่เก็บข้อมูลรายบุคคล
  - ห้ามแบ่งกลุ่มหรือยิงโฆษณาตามภาวะสุขภาพ (ข้อมูลอ่อนไหวตาม PDPA และขัดนโยบายโฆษณาของ Meta) ให้ใช้ความเครียดหรือการพักผ่อนแทนชื่อโรค สอดคล้องกับคำต้องห้ามข้อ 3.3
- **ลำดับ:** เป็นส่วนเดียวกับ Web 0 (โมดูล `insight` และด่าน `personas_confirmed` ข้อ 8.15) สร้างครั้งเดียวใช้ร่วมกันทั้งคอนเทนต์, Growth Loop และเว็บไซต์ เขียน ADR 0035 ก่อนเริ่มโค้ด แล้วทำต่อจาก Growth Content Loop
- **สถานะ (สร้างแล้ว 2026-12-03, ADR 0035, รอ merge):**
  - ADR 0035: ตรวจเงื่อนไขทุกแหล่งในตารางข้อ 8.15.4 จากเอกสารทางการแล้ว
    - Keyword Planner ต้องใช้ token ระดับ Basic ขึ้นไป (Explorer เรียก `KeywordPlanIdeaService` ไม่ได้)
    - Trends API ยังเป็น alpha
    - Places เก็บได้เฉพาะ `place_id` ห้ามเก็บรีวิว และ API ให้รีวิวไม่เกิน 5 รายการ
    - YouTube เก็บสถิติได้ไม่เกิน 30 วัน และ `search.list` มี quota แยก 100 ครั้งต่อวัน
    - Meta Ad Library API และ TikTok Commercial Content API ไม่ครอบคลุมโฆษณาเชิงพาณิชย์ในไทย ส่วน TikTok Research API เอเจนซี่ใช้ไม่ได้
    - Pantip: ข้อตกลงไม่มีข้อห้ามการอ่านกระทู้สาธารณะทีละกระทู้แล้วสรุปด้วยคำของเรา จึงเข้าเงื่อนไข D13 แล้ว แต่ยังห้ามเก็บแบบอัตโนมัติ
    - ที่ยัง **TO VERIFY**: ปริมาณค้นหาแบบช่วงหรือแบบตัวเลขบน account ที่ไม่ใช้จ่าย, quota ของ PSI, เงื่อนไขการนำข้อมูล Creative Center ไปใช้ และโปรแกรม Certified Developer ของ Pantip
    - แก้ ADR 0033 ให้อ้างถึง ADR 0035
  - `modules/insight` + schema `insight` (migration 0028–0030, FORCE RLS, ไม่มี DELETE)
    - หลักฐาน: แหล่งเป็นรายการปิดพร้อมวิธีที่อนุญาตต่อแหล่ง, หน้าสาธารณะต้องมี URL https, ข้อมูลของแบรนด์ต้องระบุชุดข้อมูล
    - ข้อความไม่เกิน 500 ตัวอักษร ผ่าน `redactPersonalData` แล้วปฏิเสธถ้ายังมี handle หรือลิงก์โปรไฟล์บุคคล
    - ข้อค้นพบ 6 ประเภท ระดับความหนักแน่นคำนวณตอนอ่าน: ≥ 3 หลักฐานจาก ≥ 2 ประเภทแหล่ง ไม่ถึงติดป้าย "อ่อน (สมมติฐาน)"
  - Persona: ร่าง → รอยืนยัน → ยืนยัน/ไม่ยืนยัน → ข้อมูลเก่า (หลักฐานใหม่สุดเกิน 8 สัปดาห์, ตรวจทุกวันจันทร์ 10:30) → เลิกใช้
    - ยืนยันผ่าน approvals ชนิด `insight.persona` (อยู่ใน `moduleDecidedKinds`) ด้วยสิทธิ์ `brand.profile.approve`
    - ส่งยืนยันได้เฉพาะเมื่อมีหลักฐานไม่เกิน 8 สัปดาห์
    - เป้าหมาย lead ต้องตรงกลุ่ม: B2C ใช้ `line_add`/`booking_request`, B2B ใช้ `b2b_quote`
  - ตัวกันภาวะสุขภาพ: ตรวจรายการคำไทย/อังกฤษด้วยตัว normalise ของ guardrail คอนเทนต์ ปฏิเสธ finding และ persona ที่แบ่งกลุ่มตามโรคหรือภาวะสุขภาพ ข้อจำกัดเขียนไว้ใน ADR (คนยืนยันคือด่านจริง)
  - ข้อมูลของแบรนด์ (read model): Search Console (คำค้นหลัก, intent, คำซ้ำ, ติดป้ายคำที่เป็นภาวะสุขภาพ), GA4 ตามช่องทาง/อุปกรณ์/หน้าแรก, Meta ต่อแคมเปญ, การจองต่อบริการ/พื้นที่ (กลุ่มที่ต่ำกว่า 3 รวมเป็น "อื่น ๆ") + อัตราจองซ้ำ และ ICP ฝั่ง B2B โดยไม่มี connector ใหม่ ส่วนอายุ/เพศ/ภูมิภาคของ GA4 ยังไม่ได้ sync
  - คอนเทนต์: `content.items.persona_id` เลือกได้เฉพาะ persona ที่ยืนยันแล้วและอยู่กลุ่มเดียวกับชิ้นงาน
  - ลีดต่อ persona: คำนวณจากกติกา attribution ของ ADR 0040 โดยมีเทสต์ยึดให้ตรงกับ `campaignCode` ของ growth
  - API, Console และ MCP:
    - สิทธิ์ `insight.read` (ทุก role) และ `insight.write` (agency_owner, strategist, creative); API 14 route
    - Console แท็บ "กลุ่มลูกค้า"
    - MCP 9 เครื่องมือ (ไม่มีเครื่องมือยืนยัน persona) และ prompt `research_audiences`
    - เพิ่มแนวทาง persona ใน `content_creator`, `content_plan_week`, `write_post`
  - ส่วนที่เหลือของ Web 0 สร้างแล้ว 2026-12-03 (ADR 0044) ดูข้อ 8.15.10

### 8.6 Local Search Engine (SEO / GEO)

- **เป้าหมาย:** ให้ลูกค้าค้นเจอทั้งบน Google Maps, Google Search และในคำตอบของ AI
- **ขอบเขต v1:** Google Business Profile, flow ขอรีวิว, ร่างคำตอบรีวิว, หน้าบริการตามพื้นที่และ GEO baseline
- **รีวิว:** ขอรีวิวเมื่อ session จบจริงตาม event จาก Booking Engine, มีเพดานความถี่ (ไม่ยิงรวด เพราะ Google เข้มงวดกับการขอรีวิวแบบสแปม), AI ร่างคำตอบตามน้ำเสียงแบรนด์แล้วคนอนุมัติก่อนโพสต์ และรีวิวลบส่งต่อทีมกู้สถานการณ์ทันที
- **GEO fact-check:** นอกจากวัดว่าแบรนด์ถูกพูดถึงไหม ให้ตรวจคำตอบของ AI search เทียบกับ Brand Profile ที่อนุมัติ (ราคา, บริการ, คำกล่าวอ้าง) ถ้าผิดให้เสนอเนื้อหาไปแก้ที่ต้นทาง
- **Quick win:** รายงาน keyword ที่ติดหน้า 2 (อันดับ 11–20) จาก Search Console จัดอันดับตามโอกาส แล้วส่งเป็น content brief เข้า Content Engine (เผยแพร่หลังคนอนุมัติเท่านั้น)
- **KPI:** การแสดงผลและการกดบน Maps, จำนวนและคะแนนรีวิว, อันดับคำค้นหลัก และ share of voice ในคำตอบของ AI
- **สถานะ (2026-12-04, ADR 0050):** v1 สร้างแล้วในโหมดกรอกเอง/CSV ระหว่างรอ GBP API (C5): โปรไฟล์และคะแนน, รีวิวของแบรนด์เอง (ลบข้อมูลส่วนบุคคลตอนนำเข้า), คำตอบและคำขอรีวิวผ่าน approval, คำขอรีวิวตาม playbook (จองเสร็จ/ดีลปิดได้) พร้อมเพดาน 180 วันต่อคน, หน้าตามพื้นที่เข้า Content Engine และ GEO fact check; ยังไม่ได้ทำ: connector GBP API, การแจ้งเตือนรีวิวลบ (มี event ใน outbox แล้ว) และการส่ง keyword หน้า 2 เป็น brief อัตโนมัติ (ยังใช้ `get_seo_page_two` ใน chat)
- **สถานะ (2026-12-21, ADR 0074):** ตัวเลข Performance ของโปรไฟล์ Google เก็บและแสดงได้โดยไม่ใช้ GBP API: ดาวน์โหลดรายงาน Insights จากตัวจัดการโปรไฟล์ธุรกิจเดือนละครั้ง (Actions → Download → Insights) ส่งให้ Claude นำเข้าด้วย `import_gbp_insights` (ระบุช่วงวันที่เอง จับคู่แถวกับโปรไฟล์ด้วย Store code); เก็บคนดูโปรไฟล์ (Search/Maps × มือถือ/คอม), โทร, ข้อความ, จอง, ขอเส้นทาง, กดเข้าเว็บ และคำค้นต่อช่วง (`local_search.performance_periods`, `search_terms`; migration 0081–0084); นำเข้าซ้ำช่วงเดิมคือแก้ตัวเลข, ช่วงที่ทับกับช่วงอื่นของโปรไฟล์เดียวกันถูกปฏิเสธ; Console มีการ์ด "ประสิทธิภาพโปรไฟล์ Google" (ช่วงล่าสุดเทียบก่อนหน้า, ย้อนหลัง, คำค้น, แจ้งเมื่อข้อมูลเก่ากว่า 40 วัน); connector GBP API จะเขียนตารางเดียวกันด้วย source `gbp_api` ภายหลัง; ยังไม่ทำ: ฟอร์มอัปโหลดไฟล์ใน Console (ตอนนี้นำเข้าผ่าน chat/MCP)

### 8.7 B2B Pipeline Engine

- **เป้าหมาย:** สร้างดีลองค์กรต่อเนื่องโดยไม่ต้องมีทีมขายใหญ่
- **ขอบเขต v1:** ICP, account research, outreach (คนอนุมัติทุกข้อความ), proposal และใบเสนอราคา, CRM และการพยากรณ์รายได้
- **Compliance:** ฐานทางกฎหมายตาม PDPA, บันทึกแหล่งที่มา, เลิกรับได้ และไม่ scrape แพลตฟอร์มที่ไม่อนุญาต
- **KPI:** จำนวน lead ที่ผ่านการคัดกรอง, อัตรา proposal → ปิดดีล, มูลค่าดีลเฉลี่ย และระยะเวลาปิดดีล
- **สถานะ v1 (2026-12-02, ADR 0036):**
  - `modules/pipeline` + schema `pipeline` (migration 0021): ICP ต่อแบรนด์พร้อมโอกาสปิดการขายต่อขั้น, องค์กร (แหล่งที่มาเป็นรายการปิด ห้าม scrape, คะแนนความเหมาะสมต้องมีเหตุผล), ผู้ติดต่อ (แหล่งที่มา + ขอเลิกรับการติดต่อแบบถาวร), ดีล, ข้อความติดต่อ และข้อเสนอ/ใบเสนอราคา
  - ขั้นของดีลเป็น state machine บริสุทธิ์ (ปิดการขายได้ต้องผ่านขั้นส่งข้อเสนอ, ปิดแล้วเปลี่ยนไม่ได้) บังคับซ้ำด้วย trigger ใน DB; ทุกการย้ายขั้นเข้า audit และส่ง event `pipeline.deal_stage_changed` (เฉพาะ id)
  - พยากรณ์รายได้: มูลค่า × โอกาสต่อขั้น รายเดือนแยกสกุลเงิน ปัดลงครั้งเดียวต่อเดือน + ยอดที่ปิดได้ปีนี้; ใบเสนอราคาคำนวณยอดด้วยจำนวนเต็ม ส่วนลดก่อน VAT 7% ปัดครึ่งขึ้นที่สตางค์ (property test ทั้งหมด)
  - ระบบไม่ส่งอะไรเอง: AI ร่างผ่านแชต ส่งขออนุมัติผ่าน approvals module ใน transaction เดียวกัน ผู้มีสิทธิ์ `pipeline.approve` อนุมัติใน Console แล้วคนส่งเองและกดบันทึก; ผู้ติดต่อที่ขอเลิกรับจะร่าง อนุมัติ หรือบันทึกว่าส่งไม่ได้ (domain + use case + trigger)
  - สิทธิ์ใหม่ `pipeline.read`, `pipeline.write`, `pipeline.approve`; API 28 route; Console แท็บ "ไปป์ไลน์ B2B"; MCP 12 เครื่องมือ (ไม่มีอีเมล/เบอร์โทรผู้ติดต่อ, ปิดดีลได้เฉพาะใน Console) และ prompt `research_account`, `draft_outreach_message`, `draft_proposal`
  - ยังไม่ทำ: sequence ติดตามผล, ย้ายขั้นอัตโนมัติเมื่อส่งข้อเสนอ, การยินยอม/ลบข้อมูลผู้ติดต่อ (งาน PDPA ที่พักไว้)

### 8.8 Media Engine

- **เป้าหมาย:** ทุกบาทของงบโฆษณาไปอยู่ที่ให้ผลตอบแทนสูงสุด
- **Guardrails:** เพดานต่อวัน, ห้ามเกินงบรวมที่ลูกค้าอนุมัติ, kill switch และ audit ทุกคำสั่ง
- **Sentinel (ต้องมีก่อนเปิดให้ระบบสั่งงานโฆษณา):**
  - **ตรวจทุกชั่วโมงจาก `analytics`:** งบใช้เร็วผิดปกติ, CPA กระโดด, Pixel/CAPI หยุดส่ง event, โฆษณาถูก reject และครีเอทีฟล้า (frequency สูง CTR ลดลง)
  - **เมื่อเจอ:** แจ้งเตือนทาง LINE พร้อมข้อเสนอว่าควรทำอะไร ทุกการแก้ผ่าน approval ยกเว้น kill switch ตามเพดานที่ลูกค้าอนุมัติไว้ล่วงหน้า
- **การสั่งงานแพลตฟอร์ม:** อ่านจาก `analytics` เขียนผ่าน API ตามข้อ 8.10 ใช้ token ตามนโยบาย credential ข้อ 8.10 และครีเอทีฟทุกชิ้นมาจาก creative registry ที่ผ่าน claims checker และอนุมัติแล้ว
- **KPI:** ต้นทุนต่อการจองหรือ lead เทียบ baseline และเวลาที่ใช้ดูแลบัญชีต่อสัปดาห์
- **สถานะ L1 (ADR 0042, 2026-12-03) — proposals only:**
  - **Guardrails ต่อแบรนด์:** เพดานรายวันและรายเดือนต่อสกุลเงิน (หน่วยย่อย), ปรับได้ไม่เกินกี่ % ต่อแคมเปญต่อข้อเสนอ (ค่าเริ่ม 30%), อายุข้อเสนอ, รายการแคมเปญที่อนุญาต; ยังไม่ตั้งค่าหรือสกุลเงินไม่มีเพดาน = ไม่รับข้อเสนอ
  - **Kill switch:** หยุด/เปิดพร้อมเหตุผลจากรายการปิด ใคร เมื่อไร เข้า audit และ outbox; ระหว่างหยุด ร่าง ส่ง และอนุมัติข้อเสนอไม่ได้; **ยังไม่หยุดโฆษณาให้จริง ต้องหยุดใน Meta Ads Manager เอง** จนกว่าจะมีสิทธิ์เขียน (Console และ Client Portal บอกไว้ทุกจุด)
  - **ผลลัพธ์ 7 และ 28 วัน:** spend, leads, purchases, CPL, ROAS และแนวโน้ม คำนวณด้วยจำนวนเต็ม ปัดครั้งเดียวแบบ half away from zero (property test)
  - **ข้อเสนอ:** งบปัจจุบันที่คนกรอกจาก Ads Manager, งบที่เสนอ, ส่วนต่าง, เหตุผล และ snapshot ตัวเลขที่อ้าง; draft → pending_approval → approved/rejected → applied_manually หรือ expired; ปฏิเสธเมื่อเกินเพดาน เกิน % ที่อนุญาต อยู่นอกรายการ หรือ kill switch หยุดอยู่; อนุมัติผ่าน approvals (`media.budget_proposal`, ตัดสินใน module เท่านั้น)
  - **สิทธิ์:** `media.read` ทุก role, `media.write` (agency_owner, strategist, performance, client_admin), `media.approve` และ `media.kill` (agency_owner, performance, client_admin)
  - **ยังเหลือ:** สิทธิ์เขียน Meta (D7) และให้ kill switch หยุดแคมเปญจริง, Google Ads, อ่านงบปัจจุบันอัตโนมัติ, Sentinel (ต้องมีก่อนเปิดสิทธิ์เขียน), อนุมัติข้อเสนองบใน Client Portal

### 8.9 Engines ช่วงเดือนที่ 4–12

- **CRM / Retention:** membership, การจองซ้ำ และ voucher (flow ข้อความบน LINE ย้ายไปข้อ 8.3 แล้ว) — KPI: อัตราจองซ้ำและ LTV
- **Experiment:** backlog ด้วย ICE score และการวิเคราะห์เชิงสถิติ รวมการทดสอบแบบหยุดโฆษณาบางพื้นที่หรือบางช่วงเวลา (holdout) เพื่อวัดผลที่แท้จริง — KPI: จำนวนการทดลองและ win rate
  - **ยังไม่ทำ MMM:** พิจารณา Meridian เมื่อมีข้อมูลข้ามช่องทางอย่างน้อย 1 ปี และงบรวมของลูกค้าถึงระดับที่ผลมีนัยสำคัญ ก่อนหน้านั้นได้ตัวเลขที่ดูน่าเชื่อแต่ไม่น่าเชื่อจริง
- **Insight:** social listening และติดตามคู่แข่ง — KPI: insight ที่ถูกนำไปใช้จริง
- **Commerce:** listing optimizer และแคมเปญวันเลขเบิ้ล สำหรับลูกค้า e-commerce
- **Creator:** ค้นหา, คัดกรอง และวัดยอดขายของ KOC

### 8.10 Data Foundation และเครื่องมือของ agent (จากการทบทวนแนวทาง Marketing Engineering, 2026-12-01)

ที่มา: ทบทวนคลิป "Marketing Engineering Crash Course with Claude Code" (Cody Schneider) แล้วรับเฉพาะหลักที่เข้ากับมาตรฐานของเรา

- **หลักข้อ 1: อ่านจาก warehouse เขียนผ่าน API** agent ไม่เรียก API ของแพลตฟอร์มเพื่อดึงข้อมูลเอง worker (Temporal schedule) sync ข้อมูลจาก Meta Ads, Google Ads, GA4, Search Console, LINE OA และ Google Business Profile เข้า schema `analytics` ของแต่ละ tenant (RLS) แบบ incremental + idempotent แล้ว agent อ่านจากที่นี่เท่านั้น
  - **เหตุผล:** ไม่ชน rate limit, ไม่เสี่ยงผิด ToS ของแพลตฟอร์ม, join ข้ามแหล่งด้วย SQL แทนให้โมเดลคิด (ลดตัวเลขที่แต่งขึ้น), ไม่เปลือง context และโยงไปถึงการจองหรือรายได้จริงได้
- **หลักข้อ 2: agent อ่านข้อมูลผ่านทางที่ปลอดภัย** ใช้ view ที่ออกแบบไว้ + login role แบบอ่านอย่างเดียว, statement timeout, จำกัดจำนวนแถว และ RLS เดิม SQL ที่โมเดลเขียนต้องรันภายใต้ role นี้เท่านั้น
- **หลักข้อ 3: ทุกคำสั่งที่เขียนออกไปข้างนอกต้องผ่านด่าน** อัปโหลดครีเอทีฟ, เปิด/ปิดโฆษณา, เปลี่ยนงบ และโพสต์คอนเทนต์ ต้องผ่าน claims checker → approval gate → activity ที่มี idempotency key → audit การเปลี่ยนงบต้องมีคนอนุมัติเสมอ (ตาม guardrails ข้อ 8.8)
- **หลักข้อ 4: credential ของแพลตฟอร์มโฆษณา** (ADR ใน Sprint 7)
  - ลูกค้าเป็นเจ้าของ Business Manager และบัญชีโฆษณาของตัวเอง แล้วให้สิทธิ์ partner กับ Business Manager ของเรา ลูกค้าถอนสิทธิ์เองได้ทุกเมื่อ
  - ใช้ Meta System User (ไม่ผูกกับคนใดคนหนึ่ง) แยก token สำหรับอ่าน (`ads_read`) กับเขียน (`ads_management`) และกำหนด asset ให้ token เฉพาะบัญชีของลูกค้ารายนั้น
  - เก็บด้วย envelope encryption ใน PostgreSQL แยกตาม tenant (ADR 0026; บน AWS ใช้ Secrets Manager), ถอดรหัสได้เฉพาะใน worker, rotate ทุก 90 วันและทันทีเมื่อสงสัยว่ารั่ว, มี runbook เพิกถอน, ไม่เคยอยู่ใน log, ใน prompt ของโมเดล หรือในระบบของผู้ให้บริการภายนอก
- **ส่งผลลัพธ์จริงกลับแพลตฟอร์มโฆษณา (offline / server-side conversions):**
  - **กลไก:** event การจอง จ่ายมัดจำ และมาใช้บริการจาก Booking Engine ถูกส่งฝั่ง server ไป Meta Conversions API และ Google Ads offline conversions พร้อม `event_id` กันนับซ้ำกับ Pixel
  - **ประโยชน์:** แพลตฟอร์มเรียนรู้จากคนที่จองจริง ไม่ใช่คนที่กดลิงก์ และ Reporting พิสูจน์ยอดจองได้
  - **PDPA:** ส่งเฉพาะ identifier ที่ hash แล้ว ตามความยินยอมใน consent banner และบันทึกใน data catalog
  - **งานรัน:** เป็น activity บน Temporal ที่ retry ได้และ idempotent
- **Creative registry:** ทุกภาพ/วิดีโอที่สร้างเก็บใน S3 + ตารางใน Postgres พร้อม prompt, โมเดล, ต้นทุน, สถานะอนุมัติ และผลลัพธ์เมื่อเผยแพร่ เพื่อย้อนดูได้และเรียนรู้ว่าครีเอทีฟแบบไหนได้ผล
- **Pain-point mining:** ดึง pain point และผลลัพธ์ที่ลูกค้าอยากได้จากรีวิว Google Maps, กระทู้ (เช่น Pantip) และคอมเมนต์ในช่องทางของลูกค้าเอง เท่าที่เงื่อนไขของแต่ละแพลตฟอร์มอนุญาต ไปเป็นมุมโฆษณา, hook และสคริปต์ UGC ทุกชิ้นผ่าน claims checker
- **ไม่เพิ่มเป็นงานแยก:** creative testing ต่อเนื่อง เพราะครอบคลุมแล้วด้วย creative registry + Experiment engine + Learning log + การจับครีเอทีฟล้าใน Sentinel
- **ไม่รับมาใช้:**
  - scrape คนที่มีส่วนร่วมกับโพสต์ LinkedIn แล้วเดาอีเมลไปส่ง cold email (ผิดเงื่อนไขแพลตฟอร์มและเสี่ยง PDPA ตามข้อ 8.7)
  - โพสต์บล็อกหรืออัปโหลดโฆษณาโดยไม่มีคนตรวจ
  - ฝากข้อมูลหรือ token ของลูกค้าไว้กับแพลตฟอร์มรวมเครื่องมือภายนอก (ความเสี่ยง R11 และผูกติดกับผู้ให้บริการรายเดียว)

### 8.11 สั่งงานผ่าน Claude chat (MCP connector)

- **เป้าหมาย:** สั่งงานและถามข้อมูลของ Agency OS จาก Claude chat (เว็บ, เดสก์ท็อป, มือถือ) และ Claude Code ได้ทันที โดยยังไม่ต้องมีหน้าจอของระบบเอง ค่าโมเดลระหว่างแชตอยู่ในแพ็กเกจ Claude ของผู้ใช้ ไม่ใช้เครดิต API ของระบบ
- **วิธี:** `apps/mcp` เป็น remote MCP server (TypeScript MCP SDK, Streamable HTTP) เพิ่มใน Claude เป็น custom connector และเรียก service เดิมผ่าน port ชุดเดียวกับ API ไม่มี business logic ซ้ำสองที่
- **ยืนยันตัวตนและสิทธิ์:**
  - OAuth 2.1 ผ่าน IdP ตัวเดียวกับระบบ ได้สิทธิ์ตาม role ของผู้ใช้คนนั้นเท่านั้น (ตารางสิทธิ์เดียวกับ API, deny by default)
  - ต้องระบุ tenant ทุกครั้ง และ RLS ยังกันข้อมูลข้ามลูกค้า
  - เป็นอีกช่องทางเข้าระบบ จึงต้องมี rate limit และบันทึก audit ทุกครั้งที่เรียกเครื่องมือ (actor + ช่องทาง `claude_chat`)
- **เครื่องมือระยะที่ 1 (อ่านอย่างเดียว):** ค้นความรู้ของแบรนด์, ดู Brand Profile และเอกสาร, ถามตัวเลขจาก `analytics` ผ่านทางอ่านของ agent (ข้อ 8.10: view + role อ่านอย่างเดียว + timeout + จำกัดแถว), ตรวจคำกล่าวอ้างในแคปชัน และดูสถานะงานเบื้องหลัง
- **ระยะที่ 2 เริ่มแล้ว (2026-12-02, ADR 0030):** chat เป็นตัวคิดหลักของระบบ เพิ่มเครื่องมือ Brand Brain (ดู/อ่าน/ค้นเอกสาร, ดู profile, บันทึก profile เป็นฉบับร่าง) และ prompt `draft_brand_profile` ร่างที่บันทึกต้องให้คนอนุมัติใน Console เสมอ การอ่านเอกสารทุกครั้งบันทึก audit
- **เครื่องมือระยะที่ 2 (เขียน ต้องผ่านด่าน):**
  - ทุกคำสั่งที่มีผลข้างนอก (โฆษณา, งบ, โพสต์, ร่าง profile) จะสร้าง approval request หรืองานบน Temporal เท่านั้น แล้วคืนเลขงานกลับมา ไม่มีเครื่องมือไหนสั่งแพลตฟอร์มภายนอกตรง ๆ
  - คนอนุมัติในระบบ ไม่ใช่ยืนยันในแชต
- **ความปลอดภัย:**
  - ข้อมูลที่ส่งกลับให้ Claude (รีวิว เอกสาร คอมเมนต์) ถือเป็นข้อมูลไม่น่าเชื่อถือที่อาจมีคำสั่งแฝง เพราะเครื่องมือเขียนต้องผ่าน approval คำสั่งแฝงจึงทำได้อย่างมากแค่ขออนุมัติ
  - ส่งเฉพาะข้อมูลที่จำเป็น (testimonial ที่ตัดข้อมูลส่วนตัวแล้ว) ไม่ส่ง secret หรือ token ออกไปเด็ดขาด
- **PDPA:** ข้อมูลที่ Claude อ่านไปถึง Anthropic ผ่านแชตของผู้ใช้ (ความเสี่ยง R11) บัญชี Claude ที่เชื่อมต้องปิดการนำข้อมูลไปเทรนโมเดล และต้องระบุช่องทางนี้ใน data catalog
- **ขอบเขตที่ไม่ใช่:** งานตามรอบเวลา (sync, รายงานรายสัปดาห์, เฝ้างบ) ยังอยู่ใน Temporal เพราะแชตทำงานเฉพาะตอนมีคนสั่ง
- **DoD ระยะที่ 1:**
  - เทสต์สิทธิ์ครบทุก role × ทุกเครื่องมือ
  - golden eval อย่างน้อย 50 เคส ว่า Claude เลือกเครื่องมือถูก และตัวเลขที่ตอบตรงกับ SQL อ้างอิง
  - p95 ของเครื่องมืออ่าน < 2 วินาที
  - ไม่มีเครื่องมือไหนคืน secret หรือข้อมูลข้าม tenant
- **KPI:** จำนวนงานที่สั่งผ่านแชตต่อสัปดาห์ และเวลาที่ประหยัดได้เทียบกับทำเอง

### 8.12 Feedback Loop: จากเสียงของตลาดสู่คอนเทนต์และแนวทางแบรนด์

- **เป้าหมาย:** นำ feedback ออนไลน์และข้อมูลจากอินเทอร์เน็ตกลับมาปรับคอนเทนต์และแนวทางแบรนด์อย่างเป็นระบบ วงจรคือ เก็บ → กลั่นเป็น insight ที่มีหลักฐาน → คนตัดสินใจ → ทำคอนเทนต์ → วัดผล → ผลย้อนกลับไปสอนระบบ โดยต่อชิ้นที่มีอยู่แล้วเข้าด้วยกัน (Learning log ข้อ 8.1, Insight และ Experiment ข้อ 8.9, pain-point mining ข้อ 8.10)
- **แหล่งข้อมูล (เรียงตามความน่าเชื่อถือ):**
  - **ของเราเอง (ใช้ก่อน):** แชต LINE OA, คำถามที่ agent ตอบไม่ได้และ `handoffReason`, แบบสอบถามหลัง session, รีวิว Google ของร้าน, คอมเมนต์และ DM ในเพจของลูกค้า, ผลคอนเทนต์และยอดจองจาก `analytics`
  - **สาธารณะ:** รีวิว Google Maps ของคู่แข่ง, กระทู้ Pantip, คอมเมนต์ TikTok/YouTube ในหมวดเดียวกัน, คำค้นจาก Search Console และการถูกพูดถึงในคำตอบของ AI search (GEO)
  - **ไม่เก็บ:** กลุ่ม Facebook ปิด และแพลตฟอร์มที่ห้าม scrape
- **วงจรทำงาน:**
  1. **เก็บ:** connector บน Temporal, ใช้ API อย่างเป็นทางการก่อน, ตัดข้อมูลส่วนตัวด้วย redaction ก่อนเก็บ
  2. **จัดประเภทด้วย AI:** หัวข้อ, ความรู้สึก, pain point, ผลลัพธ์ที่อยากได้, ข้อโต้แย้ง, ภาษา และความเสี่ยงด้านคำกล่าวอ้าง พร้อม golden eval อย่างน้อย 50 เคส
  3. **รวมเป็น insight:** ทุกชิ้นมีจำนวนครั้ง, แหล่งที่มา, ช่วงเวลา และตัวอย่างคำพูดแบบไม่ระบุตัวตน
  4. **คนตัดสินใจ:** insight ไปได้ 3 ทาง คือ ความรู้ใหม่ใน Brand Brain, สมมติฐานใน Experiment backlog (ICE) หรือข้อเสนอต่อบริการของลูกค้า
  5. **ทำคอนเทนต์:** ผ่าน claims checker และการอนุมัติ
  6. **วัดผล:** เทียบกลุ่มควบคุมหรือ baseline แล้วบันทึกผลเข้า Learning log
- **วงจรแรกที่ต้องทำ:** คำถามที่ agent ตอบไม่ได้ จัดกลุ่มรายสัปดาห์ → รายการเรื่องที่เอกสารของแบรนด์ขาด → AI ร่างเอกสารเพิ่ม → คนอนุมัติ → เข้า Brand Brain
- **กติกา:**
  - ห้ามแก้ตัวตนแบรนด์อัตโนมัติ การเปลี่ยนน้ำเสียง, positioning หรือคำต้องห้าม ทำได้แค่เสนอ Brand Profile เวอร์ชันใหม่ให้คนอนุมัติ
  - ยึดสิ่งที่ลูกค้าทำ (ยอดจอง, CTR) มากกว่าสิ่งที่ลูกค้าพูด คอมเมนต์ใช้ตั้งสมมติฐาน การขยายผลต้องอิงตัวเลขพฤติกรรม
  - ภาษาของลูกค้าอาจเป็นคำต้องห้ามสำหรับแบรนด์ wellness (เช่น "หายนอนไม่หลับ") ระบบต้องจับแล้วเสนอคำที่ใช้ได้แทน ห้ามนำคำพูดลูกค้าไปใช้ตรง ๆ
  - ข้อมูลจากภายนอกเป็นข้อมูลไม่น่าเชื่อถือ ใช้แนวป้องกัน prompt injection แบบเดียวกับ agent ตัวอื่น
  - PDPA: เก็บเฉพาะข้อมูลที่รวมยอดแล้วหรือคำพูดที่ไม่ระบุตัวตน, ลบข้อมูลดิบตามระยะเวลาที่กำหนดใน data catalog, บันทึกฐาน legitimate interest และระบุทุกแหล่งใน data catalog
- **DoD v1 (วงจรแรก):** จัดกลุ่มคำถามที่ตอบไม่ได้ทุกสัปดาห์อัตโนมัติ, ร่างเอกสารที่ขาดพร้อมอ้างอิงคำถามต้นทาง และไม่มีอะไรเข้า Brand Brain โดยไม่ผ่านการอนุมัติ
- **KPI:** อัตราคำถามที่ agent ตอบไม่ได้ (ต้องลดลงทุกเดือน), สัดส่วนคอนเทนต์ที่มาจาก insight และ win rate เทียบกับคอนเทนต์ทั่วไป

### 8.13 Client Onboarding & Data Readiness

- **เป้าหมาย:** onboard ลูกค้าได้เร็ว แม้เป็นแบรนด์ใหม่หรือไม่เคยเก็บข้อมูลเพื่อเอเจนซี ระบบหาเองจากข้อมูลสาธารณะ รู้ว่าแต่ละ engine ต้องใช้ข้อมูลอะไร และถามลูกค้าเฉพาะสิ่งที่ยังขาด
- **ขอบเขตที่ชัด:** ระบบหาเองได้เฉพาะข้อมูลสาธารณะ ข้อมูลภายใน (บัญชีโฆษณา, GA4, แชต LINE) ลูกค้าต้องให้สิทธิ์เอง ไม่ขอรหัสผ่านและไม่ login แทนลูกค้าเด็ดขาด
- **ขั้นตอน:**
  1. **สแกนข้อมูลสาธารณะ (เมื่อลูกค้าอนุญาต):**
     - **แหล่ง:** เว็บไซต์ของแบรนด์ (นำเข้าเป็นเอกสาร Brand Brain), Google Business Profile, เพจ Facebook/Instagram/TikTok, รีวิว, โฆษณาที่ลงอยู่ใน Meta Ad Library, ตำแหน่งในผลค้นหา และการถูกพูดถึงใน AI search
     - **วิธีดึง:** ใช้ API อย่างเป็นทางการก่อน และเนื้อหาที่ดึงมาถือเป็นข้อมูลไม่น่าเชื่อถือ
  2. **ร่างข้อมูลแบรนด์ให้ก่อน:** ใช้ตัวร่าง profile (ข้อ 8.1) ร่าง Brand Profile จากข้อมูลสาธารณะ ติดป้าย "จากข้อมูลสาธารณะ ต้องยืนยัน" ลูกค้าแค่ตรวจแก้ ไม่ต้องกรอกจากศูนย์
  3. **ทะเบียนข้อมูลที่ต้องใช้ (Data Requirement Registry):** ระบุของแต่ละ engine พร้อมระดับ (blocker / สำคัญ / มีก็ดี), วิธีได้มา, ผู้รับผิดชอบ และฐานทางกฎหมาย
     - **Brand Brain:** บริการ ราคา นโยบาย FAQ และรีวิวที่ได้รับความยินยอม
     - **วิจัยแบรนด์ (research, ADR 0047):** Research Dossier ที่อนุมัติแล้ว (blocker ระบบตรวจเองจาก research program ของแบรนด์) เป็นขั้นที่ทุกแบรนด์ต้องผ่านก่อน content, ads, B2B และเว็บ
     - **Conversation:** สิทธิ์ LINE OA Messaging API
     - **Reporting:** สิทธิ์ GA4 และ Search Console, Meta Pixel/CAPI ที่ยิงถูกต้อง
     - **Media:** สิทธิ์ partner ใน Business Manager ของลูกค้า, วิธีชำระเงินของบัญชีโฆษณา และงบที่อนุมัติ
     - **Local Search:** สิทธิ์ manager ของ Google Business Profile และโปรไฟล์ที่ Google ยืนยันแล้ว (ระบบตรวจเองจากโปรไฟล์ที่บันทึกในแท็บ Local / รีวิว, ADR 0050)
     - **Booking:** บริการ ผู้ให้บริการ วันว่าง และพื้นที่
     - **Compliance:** privacy notice, consent banner, ความยินยอมใช้รีวิว และคำกล่าวอ้างต้องห้าม
     - **ตาม business model ของแบรนด์ (ADR 0049):** ทะเบียนเพิ่ม engine `content`, `pipeline`, `web` และแต่ละรายการระบุ `appliesTo` (เช่น ข้อมูลระบบจองถามเฉพาะ `service_booking`, ผู้รับ lead ถามเฉพาะแบรนด์ที่ทำงานกับ lead); readiness report นับเฉพาะรายการที่ใช้กับ model ของแบรนด์และเรียง engine ตามลำดับที่ playbook แนะนำ (`engineOrder`) ยังเป็นรายงานอย่างเดียว ไม่คุมการเปิด engine; แบรนด์ที่ยังไม่ตั้ง business model ใช้ playbook เดิม (wellness แบบจองคิว) จนกว่าจะมีคนตั้งในแท็บตั้งค่าแบรนด์
  4. **Data Readiness Report:** เทียบทะเบียนกับสิ่งที่สแกนพบและสิ่งที่ลูกค้าให้มาแล้ว แสดงว่ามีอะไร ขาดอะไร และอะไรต้องยืนยัน
  5. **ถามเฉพาะสิ่งที่ขาด:**
     - ระบบสร้างแบบฟอร์มภาษาไทย ส่งทาง LINE หรือเปิดผ่านลิงก์
     - การให้สิทธิ์ทุกอย่างมีคู่มือทีละขั้นผ่านช่องทางทางการ (partner access, เชิญเป็น manager)
     - ระบบตรวจเองว่าได้สิทธิ์แล้ว (ทดสอบอ่านด้วย token อ่านอย่างเดียว)
  6. **ชุดตั้งต้นวันแรกสำหรับแบรนด์ที่ยังไม่มีข้อมูล:**
     - **ติดตั้งให้:** GA4, Meta Pixel + CAPI, Search Console, Google Business Profile, LINE OA, แบบแผน UTM และ template privacy notice + consent banner
     - **เก็บ baseline:** 2–4 สัปดาห์ เพื่อใช้พิสูจน์ผลงานภายหลัง
  7. **Readiness score คุมการเปิด engine:** engine เปิดได้เมื่อ blocker ของมันครบ (เช่น Media Engine ยิงโฆษณาไม่ได้จนกว่าจะมีสิทธิ์ partner, Pixel ยิงถูก และมีงบที่อนุมัติ) ลูกค้าเห็นความคืบหน้าเป็นตัวเลข
- **PDPA:** ข้อมูลธุรกิจสาธารณะใช้ได้ ส่วนรีวิวที่มีข้อมูลส่วนบุคคลใช้แบบรวมยอดหรือไม่ระบุตัวตน ทุกแหล่งบันทึกใน data catalog
- **DoD v1:**
  - onboard ลูกค้า #1 ด้วย checklist นี้ได้ครบ
  - ทุก blocker มีสถานะ ผู้รับผิดชอบ และหลักฐาน
  - ไม่มีข้อมูลจากการสแกนไหนเข้า Brand Brain โดยไม่ผ่านการยืนยันของลูกค้า
- **KPI:** จำนวนวันตั้งแต่เซ็นสัญญาถึง engine แรกเปิดใช้งาน, จำนวนคำถามที่ต้องถามลูกค้า (ต้องลดลง) และ readiness score เฉลี่ยในสัปดาห์แรก

### 8.14 Web Engine: ออกแบบ สร้าง และดูแลเว็บของแบรนด์ (ADR 0033 — Proposed, รอ D9)

- **เป้าหมาย:** สร้างเว็บระดับ enterprise ที่สวย ใช้งานได้จริง และขายได้ จากข้อมูลใน Brand Brain ให้ลูกค้าเลือกจากหลายดีไซน์ แล้วดูแลคอนเทนต์ต่อจาก Agency OS ได้ตลอดสัญญา
- **หลักการ: ดีไซน์คือข้อมูล ไม่ใช่โค้ดที่ AI เขียน**
  - ดีไซน์แต่ละแบบ (`DesignDirection`) ประกอบด้วยแนวคิด, design tokens (สี ตัวอักษร ระยะ มุม เงา การเคลื่อนไหว), แนวภาพ และการเรียง section ของแต่ละหน้า
  - แสดงผลด้วย component ที่ทีมรีวิวแล้วใน `packages/site-kit` เท่านั้น AI ไม่เขียน HTML/CSS/JS ที่รันบนเว็บ
  - ผลคือคุณภาพขั้นต่ำเท่ากันทุกเว็บ (WCAG 2.2 AA, Lighthouse ≥ 95, ตัวอักษรไทย, schema.org, consent banner, CSP) และกันสคริปต์แปลกปลอมจาก output ของโมเดล
- **Design Studio (ADR 0046, Proposed 2026-12-03):** หลังจาก Founder ไม่ผ่านดีไซน์ของลูกค้า #1 สามรอบ ดีไซน์ทุกแบบต้องผ่านขั้นนี้:
  - เริ่มจาก art direction: big idea ที่ผูกกับ finding ของ persona, reference อย่างน้อย 6 ชิ้น, signature element, ระบบตัวอักษรไทย/อังกฤษ, จังหวะ layout, แนวภาพ + shot list และ motion โดย 3 แบบในรอบเดียวกันต้องต่างกันจริง
  - คลังความรู้ดีไซน์ (`packages/design-knowledge`): เว็บอ้างอิง, กฎ typography ภาษาไทย และรายการ "หน้าตาแบบ AI" ที่ห้ามใช้
  - วงจรวิจารณ์: render ด้วย Playwright → chat ให้คะแนน 10 เกณฑ์เทียบกับคู่แข่งที่ดีที่สุด ต้องไม่มีข้อไหนต่ำกว่า 4, เฉลี่ย ≥ 4.3 และอย่างน้อย 2 รอบ ก่อนถึง Creative Director
  - site-kit มี section variant และ motion ที่ยืดหยุ่นพอจะสื่อแนวคิด, ภาพจริงก่อน (stock มีใบอนุญาตใช้ได้แค่ preview), บทเรียนดีไซน์ที่คนอนุมัติแล้วโหลดทุกครั้ง
  - pilot: Claude Code สร้าง 3 แบบของลูกค้า #1 เป็น prototype HTML/CSS ตามขั้นตอนนี้ก่อนเริ่มโค้ด Web 1
- **ขั้นตอน:**
  1. **ร่าง:** Claude chat อ่าน profile ที่อนุมัติแล้วกับ asset แล้วร่าง 3 ดีไซน์ต่อรอบผ่าน MCP (`draft_design_directions` → `save_design_direction_draft`) ตาม ADR 0030
  2. **ตรวจอัตโนมัติ:** schema, contrast ทุกคู่สีที่ใช้, render หน้า home/บริการ/องค์กร ที่ 390/768/1,440 px แล้วรัน axe + Lighthouse และ claims checker กับข้อความทั้งหมด ดีไซน์ที่ไม่ผ่านจะไม่ถูกส่งให้ลูกค้า
  3. **คัดภายใน:** Creative Director อนุมัติหรือส่งกลับใน Console
  4. **ลูกค้าเลือก:** หน้าเปรียบเทียบดีไซน์แบบเคียงกัน แต่ละแบบมีแนวคิดและเหตุผลที่ผูกกับกลุ่มลูกค้า, palette + ตัวอย่างตัวอักษร, ภาพเต็มหน้าทุกขนาดจอ และ preview ที่คลิกได้จริง (login ผ่าน Keycloak, ไม่ให้ search engine เก็บ) ลูกค้าคอมเมนต์ได้ทีละดีไซน์ และตัดสินผ่าน approval (`web.design_direction.select`) แก้ได้ 2 รอบ (D12)
  5. **สร้าง workspace ของเว็บ:** workflow `provisionSiteWorkspace` สร้าง site record, Git repo ส่วนตัวของเว็บนั้นจาก `templates/brand-site` (ผ่าน GitHub App), environment staging + production, deploy target และ token อ่านคอนเทนต์ของเว็บนั้น
  6. **ดูแลคอนเทนต์ต่อ:** ร่างหรือแก้หน้าใน chat (`save_page_draft`) หรือใน Console → claims checker + ตรวจลิงก์ → คนอนุมัติ (L1) → build + deploy → smoke test → ถ้าพังย้อนกลับเวอร์ชันก่อนอัตโนมัติ
- **ที่อยู่ของเว็บ (D10):** port `DeployTarget` เดียว 4 แบบ
  - `managed` (ค่าเริ่มต้น): เราโฮสต์บน DigitalOcean App Platform แยก app ต่อเว็บ หลัง Cloudflare
  - `client_static`: อัปโหลดขึ้น server ของลูกค้าผ่าน SFTP/rsync (SSH key, user ที่เขียนได้เฉพาะโฟลเดอร์เว็บ) หรือ bucket แบบ S3 สลับเวอร์ชันแบบ atomic
  - `client_git`: push เข้า repo ของลูกค้า แล้ว CI ของลูกค้า deploy เอง
  - `client_cms`: sync คอนเทนต์เข้า CMS เดิม (เริ่มจาก WordPress) ดีไซน์ได้เต็มเฉพาะเมื่อติดตั้ง theme ที่เราสร้าง
  - ขอเฉพาะ credential สำหรับ deploy ไม่ขอรหัส admin, เก็บใน vault (ADR 0028), ถอดรหัสเฉพาะใน worker และ audit ทุกครั้ง
- **ข้อมูล:** Agency OS เป็นต้นทางของคอนเทนต์ (schema `web`, FORCE RLS) repo ของเว็บเก็บแค่ดีไซน์และ config ไม่มีคอนเทนต์หรือ secret ฟอร์มบนเว็บส่งเข้า Agency OS (rate limit, Turnstile, บันทึก consent) และ GA4/Search Console ต่อเข้า `analytics` ทันที
- **รวมกับ engine อื่น:** หน้าบริการตามพื้นที่ของ Local Search (8.6) และ content brief จาก keyword หน้า 2 ใช้ Web Engine เป็นที่เผยแพร่, Booking (8.4) ฝังปุ่มจองบนเว็บ, Content Engine (8.5) ส่งบทความเข้าหน้า article
- **Autonomy:** ดีไซน์: คนคัด + ลูกค้าเลือก; การเผยแพร่ทุกครั้ง: L1; อัตโนมัติได้แค่ rollback; มี kill switch หยุดการเผยแพร่ต่อเว็บ
- **แผนงาน (หลัง D9):** ทำตามลำดับ Web 0–4 ในข้อ 8.15.10 ซึ่งเพิ่มขั้นวิจัยตลาดก่อนดีไซน์ และขั้น QA/launch ก่อนขึ้น production; หน้าตามพื้นที่จาก Local Search และปุ่มจองจาก Booking ต่อเข้ามาเมื่อ engine นั้นพร้อม
- **DoD v1:**
  - Lighthouse ≥ 95 ทั้ง 4 หมวดบนมือถือ และ axe ไม่มี violation ทุกหน้า
  - คำกล่าวอ้างต้องห้ามบนเว็บที่เผยแพร่ = 0
  - เผยแพร่ได้เฉพาะผ่าน approval → outbox → workflow (มีเทสต์พิสูจน์) และ rollback ได้ใน 5 นาที
  - isolation suite ครอบคลุม schema `web` และเทสต์สิทธิ์ครบทุก role × endpoint × เครื่องมือ MCP
  - ไม่มี credential ของลูกค้าหลุดออกนอก vault หรืออยู่ใน log
- **KPI:** เวลาตั้งแต่เริ่ม brief ถึงลูกค้าเลือกดีไซน์, อัตราที่ลูกค้าเลือกได้ในรอบแรก, Core Web Vitals ที่ p75, conversion rate ของฟอร์มและปุ่มจอง และจำนวนหน้าที่เผยแพร่ต่อเดือน

### 8.15 Website Launch Workflow: จากการวิจัยตลาดถึงวัน launch (ต่อยอดข้อ 8.14, รอ D9)

> **แก้ไขโดย ADR 0047 (2026-12-04, Founder ตัดสินใจ):** ขั้น 1 · Research (ข้อ 8.15.4) ไม่ได้อยู่ใน launch แล้ว แต่เป็น **การวิจัยแบรนด์ (brand research program) หนึ่งชุดต่อแบรนด์ ที่ทุกแบรนด์ต้องผ่านและทุก engine ใช้ร่วมกัน** (content, ads, B2B และเว็บ) อยู่ที่ `/brands/:brandId/research` และแท็บ "วิจัยแบรนด์" ใน Console
>
> - research program มีขั้น `collecting` → `submitted` → `approved` ผ่านด่านเดียว `web.research.dossier_approved` (สิทธิ์ `research.manage`) เปิดกลับไป `collecting` ได้พร้อมเหตุผลจากรายการเดิม ขอบเขตงานวิจัย (research scope: เป้าหมาย กลุ่ม B2C/B2B พร้อม conversion เว็บเดิม ข้อจำกัด และ baseline) ย้ายจาก Launch Brief มาอยู่ที่ program
> - ไม่มีด่าน `personas_confirmed` ระดับ launch แล้ว: persona ยังต้องยืนยันทีละตัวใน insight และ dossier ตรวจว่าทุกกลุ่มใน scope มี persona ที่ยืนยันแล้ว
> - launch ยังมี intake ของตัวเอง หลังอนุมัติ intake จะรอที่ `research` จน research ของแบรนด์อนุมัติ แล้ว `start_strategy` ไป `strategy` ทันทีพร้อมบันทึกเวอร์ชัน dossier ที่ใช้
> - ข้อความในข้อ 8.15.2–8.15.4 ด้านล่างที่พูดถึง Launch Brief, `web.launch.research_approved` และ `web.launch.personas_confirmed` ให้อ่านตาม ADR 0047

> **สำหรับ agent ที่รับช่วงไปทำ:** ข้อนี้คือสเปกที่ต้องทำตาม อ่านคู่กับข้อ 8.10–8.14, ADR 0026, 0028, 0030, 0031, 0032 (Booking), 0033 และ ENGINEERING_STANDARDS ห้ามเริ่มเขียนโค้ดก่อน Founder อนุมัติ D9 และ ADR 0035 (ข้อ 8.15.9) รายการที่ติด **TO VERIFY** ต้องตรวจจากเอกสารทางการก่อนใช้ และบันทึกผลใน ADR

#### 8.15.1 เป้าหมายและหลักการ

- **ผลลัพธ์:** เว็บที่พร้อม launch เพื่อโปรโมทแบรนด์ ทุกการตัดสินใจเรื่องโครงหน้า คอนเทนต์ และดีไซน์ อธิบายได้ด้วยหลักฐานว่า **ลูกค้าของแบรนด์คือใคร ค้นหาอะไร พูดภาษาอะไร กังวลเรื่องอะไร และคอนเทนต์แบบไหนได้ผลในหมวดนี้ตอนนี้**
- **หลักการ 6 ข้อ:**
  1. **หลักฐานก่อนความเห็น:** ทุก finding ต้องมีแหล่งที่มา (URL หรือ dataset, วันที่เข้าถึง, วิธีได้มา) ถ้าไม่มีหลักฐานต้องติดป้าย "สมมติฐาน" และส่งเข้า Experiment backlog หลัง launch
  2. **ข้อมูลของเราเองก่อนข้อมูลสาธารณะ:** GA4, Search Console, Meta Ads, แชต LINE และรีวิวของแบรนด์ (ผ่าน warehouse ข้อ 8.10) เชื่อถือได้มากกว่าการสังเกตจากภายนอก
  3. **ได้มาอย่างถูกกติกา:** ใช้ API ทางการ หรือให้ Claude chat เปิดอ่านหน้าสาธารณะทีละหน้าแล้วสรุป ห้าม crawl จำนวนมาก, ห้าม scrape หน้าที่ต้อง login หรือแพลตฟอร์มที่ห้าม, ห้ามเก็บข้อมูลส่วนบุคคลของคนบนอินเทอร์เน็ต (เก็บเฉพาะยอดรวมและคำพูดที่ไม่ระบุตัวตน)
  4. **ตามสถาปัตยกรรมเดิม:** Claude chat คิดและร่าง (ADR 0030), worker ดึงข้อมูลจาก API เป็นรอบเข้า warehouse แล้ว agent อ่านจากตรงนั้น (ข้อ 8.10), ทุกสิ่งที่บันทึกต้องผ่าน API + สิทธิ์ + audit และทุกด่านต้องมีคนอนุมัติในระบบ
  5. **คำกล่าวอ้างปลอดภัยตั้งแต่ต้นทาง:** หัวข้อที่ต้องใช้คำกล่าวอ้างทางการแพทย์ถึงจะได้ผล (เช่น "รักษาโรคนอนไม่หลับ") ถูกตัดออกตั้งแต่ขั้นวิจัย แล้วเสนอมุมที่ใช้ได้แทน
  6. **agent คนไหนต่อก็ทำต่อได้ถูก:** สถานะของงาน launch อยู่ในระบบ ไม่อยู่ในประวัติแชต agent ที่เชื่อมเข้ามาเรียก `get_launch_project` แล้วรู้ทันทีว่าอยู่ขั้นไหน ขาดอะไร และต้องใช้ prompt ตัวไหนต่อ

#### 8.15.2 ภาพรวมขั้นตอนและด่านอนุมัติ

`web.launch_projects` เป็น state machine ต่อแบรนด์ เดินหน้าได้เมื่อผ่านด่านเท่านั้น ย้อนกลับได้แต่ต้องระบุเหตุผลจากรายการที่กำหนด และบันทึก audit

| #   | ขั้น (`stage`) | ใครทำ                     | ผลลัพธ์ที่ต้องได้                                                                                                                    | ด่าน (approval kind)                                                       | ผู้อนุมัติ                                      | เวลาเป้าหมาย        |
| --- | ------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ------------------------------------------ | ------------------ |
| 0   | `intake`     | Strategist + chat         | Launch Brief: เป้าหมายธุรกิจ, conversion หลัก, KPI + baseline, กลุ่มลูกค้าเริ่มต้น, โดเมน, เว็บเดิม, ข้อจำกัด และ readiness ของข้อมูล (ข้อ 8.13) | `web.launch.intake_approved`                                              | agency_owner หรือ strategist                | 1–2 วัน             |
| 1   | `research`   | chat + worker             | Research Dossier: หลักฐาน, finding, persona, keyword universe, คู่แข่ง, เทรนด์คอนเทนต์, GEO baseline และรายการหัวข้อที่ห้ามใช้             | `web.launch.research_approved` แล้ว `web.launch.personas_confirmed`        | strategist + creative, แล้ว client_approver | 5 วันทำการ          |
| 2   | `strategy`   | chat + Strategist         | Site Strategy: sitemap, page brief ทุกหน้า, keyword → หน้า, เส้นทาง conversion, measurement plan และ content calendar 90 วัน        | `web.launch.strategy_approved`                                            | strategist + client_approver               | 2–3 วัน             |
| 3   | `design`     | chat + Creative Director  | ดีไซน์ 3 แบบที่อ้างอิง persona และ strategy แล้วลูกค้าเลือก (ข้อ 8.14)                                                                    | `web.design_direction.select`                                             | client_approver หรือ client_admin           | 5 วัน (รวมแก้ 1 รอบ) |
| 4   | `content`    | chat + Creative Director  | คอนเทนต์ครบทุกหน้า + บทความ launch + หน้ากฎหมาย ผ่าน claims checker                                                                 | `web.page.publish` รายหน้า (ไปที่ staging) แล้ว `web.launch.content_approved` | creative, แล้ว client_approver              | 5–7 วัน             |
| 5   | `build_qa`   | ระบบ + Marketing Engineer | staging สมบูรณ์ + Launch Readiness Report ที่ผ่านทุกข้อบังคับ                                                                           | `web.launch.uat_accepted`                                                 | client_approver                            | 3–5 วัน             |
| 6   | `launch`     | Marketing Engineer + ระบบ | DNS cutover, ส่ง sitemap, ตรวจ tracking และแผนประกาศเปิดตัวที่อนุมัติแล้ว                                                               | `web.launch.go_live`                                                      | agency_owner + client_admin                | 1 วัน               |
| 7   | `hypercare`  | ทุกฝ่าย                     | รายงานวันที่ 1, 7, 14 และแก้ปัญหาตามระดับความรุนแรง                                                                                   | `web.launch.hypercare_closed`                                             | agency_owner                               | 14 วัน              |
| 8   | `live`       | Feedback Loop             | รายงาน 30/60/90 วันเทียบ baseline, refresh งานวิจัยรายเดือน และ experiment                                                          | —                                                                         | —                                          | ต่อเนื่อง             |

รวมเป้าหมาย 4–6 สัปดาห์ต่อแบรนด์ตั้งแต่ intake ถึง launch

#### 8.15.3 ขั้น 0 · Intake

- **chat ใช้ prompt `launch_intake`** อ่าน Brand Profile ที่อนุมัติ, คะแนนความพร้อมจาก `get_data_readiness` (ข้อ 8.13, ADR 0031) และ `analytics` แล้วร่าง Launch Brief ผ่าน `save_launch_brief_draft`
- **Launch Brief ต้องมี:**
  - เป้าหมายธุรกิจ 1–3 ข้อ และ conversion หลักต่อกลุ่ม เช่น B2C: เพิ่มเพื่อน LINE / ขอจอง, B2B: ขอใบเสนอราคา
  - KPI พร้อม baseline (ถ้าไม่มีให้ระบุว่าเริ่มเก็บวันไหน)
  - กลุ่มลูกค้าเริ่มต้นจาก profile (เป็นสมมติฐานจนกว่าขั้นวิจัยจะยืนยัน)
  - โดเมนและเจ้าของ DNS, เว็บเดิม (URL ทั้งหมดสำหรับทำ redirect), hosting target (D10)
  - asset ที่มี (ภาพจริง วิดีโอ โลโก้) และสิทธิ์ใช้งาน, ข้อจำกัดด้านกฎหมาย และ deadline
- **blocker ที่ต้องครบก่อนผ่านด่าน:** profile อนุมัติแล้ว, รายการคำต้องห้ามผ่านทนาย, เข้าถึง Search Console + GA4 ได้ (ถ้ามีเว็บเดิม), privacy notice มีร่าง

#### 8.15.4 ขั้น 1 · Research: รู้ว่าลูกค้าคือใคร ค้นหาอะไร และคอนเทนต์แบบไหนได้ผล

**แหล่งข้อมูล วิธีได้มา และเงื่อนไข** (เรียงตามลำดับที่ต้องใช้)

> ผลการตรวจรายการ **TO VERIFY** ในตารางนี้จากเอกสารทางการบันทึกไว้ใน ADR 0035 §1 แล้ว (2026-12-03) ใช้ ADR เป็นหลักเมื่อข้อความในตารางนี้ต่างจาก ADR

| ลำดับ | แหล่ง                                                                         | ได้อะไร                                                                             | วิธีได้มา                                                                                             | เงื่อนไข / สถานะ                                                                                         |
| ---- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1    | Brand Brain + ข้อมูลของแบรนด์ใน `analytics` (GA4, Search Console, Meta Ads)     | บริการ ราคา, คำค้นที่คนใช้หาเราจริง, หน้าที่คนเข้า, ช่องทางที่ได้ผล, กลุ่มอายุ/เพศ/พื้นที่ที่ตอบสนองโฆษณา | MCP อ่าน warehouse (มีแล้ว)                                                                           | ใช้ได้ทันที                                                                                                |
| 2    | แชต LINE OA, คำถามที่ agent ตอบไม่ได้, รีวิว Google ของแบรนด์, คอมเมนต์ในเพจของแบรนด์ | คำถามจริง ข้อกังวล ภาษาที่ลูกค้าใช้                                                        | connector ข้อ 8.12 + redaction                                                                      | ต้องมีความยินยอม/ฐาน PDPA ตาม data catalog                                                                |
| 3    | Google Ads Keyword Planner (`KeywordPlanIdeaService`)                        | ปริมาณค้นหารายเดือน, แนวโน้ม 12 เดือน, การแข่งขัน, ไอเดีย keyword (ไทย, กรุงเทพฯ/ทั้งประเทศ)  | worker เรียก Google Ads API เป็นรอบเข้า `analytics.keyword_metrics`                                   | ต้องมี developer token (C5) **TO VERIFY** ระดับสิทธิ์ที่เรียกบริการนี้ได้ ระหว่างรอใช้ Search Console + การสังเกต SERP |
| 4    | Google Trends                                                                | ความสนใจตามเวลา ฤดูกาล หัวข้อที่กำลังขึ้น                                                  | Trends API (alpha) ถ้าได้สิทธิ์ ไม่งั้นให้ chat เปิดดูหน้า Trends แล้วบันทึกสิ่งที่เห็นพร้อม URL                        | **TO VERIFY** ว่าเปิดให้ใช้ API หรือยัง (C13)                                                                |
| 5    | ผลค้นหา Google (SERP), People Also Ask, AI Overviews                          | ใครติดอันดับ, รูปแบบคอนเทนต์ที่ Google เลือก, คำถามต่อเนื่อง                                  | chat ค้นและเปิดดูด้วย web search ของตัวเอง ทีละคำค้นสำคัญ (ไม่เกิน 30 คำค้นต่อรอบ) บันทึกคำค้น วันที่ และ 10 อันดับแรก | ห้ามใช้ตัว scrape SERP อัตโนมัติ (ผิดข้อตกลงของ Google)                                                        |
| 6    | เว็บคู่แข่ง 5–10 ราย                                                             | โครงหน้า บริการ ราคา จุดสร้างความเชื่อมั่น วิธีจอง ความลึกของคอนเทนต์                          | chat เปิดอ่านหน้าสาธารณะ                                                                              | ทำตาม robots.txt ไม่คัดลอกข้อความ เก็บเป็นข้อสังเกตของเรา                                                     |
| 7    | PageSpeed Insights API + CrUX API                                            | ความเร็วจริงของเว็บคู่แข่งและเว็บเดิม (Core Web Vitals)                                    | worker เรียก API ทางการ                                                                             | ใช้ API key ฟรี (C14)                                                                                    |
| 8    | Google Places API (New)                                                      | คะแนนและจำนวนรีวิวของคู่แข่ง, หมวดธุรกิจ, พื้นที่                                             | worker เรียก API ทางการ                                                                             | **TO VERIFY** ข้อจำกัดเรื่องการเก็บ cache (เก็บ place_id ได้ ข้อมูลอื่นต้องตามเงื่อนไข) และรีวิวที่ API ให้มีจำนวนจำกัด     |
| 9    | YouTube Data API v3                                                          | วิดีโอยอดนิยมในหมวด (ยอดวิว ไลก์ คอมเมนต์ ความยาว), ธีมจากคอมเมนต์สาธารณะ                  | worker ค้นตาม keyword cluster ภูมิภาค TH เข้า `analytics.youtube_topic_stats` และสรุปคอมเมนต์เป็นยอดรวม   | quota รายวันจำกัด (search ใช้ quota สูง) ต้องวางงบ quota ต่อแบรนด์ (C12)                                      |
| 10   | TikTok Creative Center, Instagram, Facebook (สาธารณะ)                        | hashtag/เสียง/รูปแบบที่กำลังนิยม, โฆษณาเด่นในหมวด                                         | chat เปิดดูหน้าสาธารณะและบันทึกข้อสังเกต; Instagram hashtag search ผ่าน Graph API ของบัญชี business ถ้าได้สิทธิ์  | TikTok Research API ใช้ได้เฉพาะนักวิจัยวิชาการ จึงไม่ใช้; **TO VERIFY** เงื่อนไข hashtag search                   |
| 11   | Meta Ad Library                                                              | ข้อความ/ครีเอทีฟ/ข้อเสนอที่คู่แข่งยิงอยู่ และระยะเวลาที่ยิง (ยิงนาน = น่าจะได้ผล)                    | chat เปิดดูหน้าเว็บ Ad Library ทีละแบรนด์                                                                | API ในไทยครอบคลุมเฉพาะโฆษณาการเมือง/ประเด็นสังคม **TO VERIFY** จึงใช้การดูทีละหน้า                              |
| 12   | ชุมชน: Pantip, กลุ่มสาธารณะ, รีวิวบล็อก                                            | pain point, คำถามก่อนซื้อ, ข้อโต้แย้ง, ภาษาที่ใช้จริง                                        | chat ค้นและอ่านกระทู้ทีละกระทู้แล้วสรุป                                                                     | **TO VERIFY** ข้อตกลงการใช้งานของ Pantip ก่อนใช้; ห้ามกลุ่มปิด; เก็บเฉพาะ URL + สรุป + คำพูดที่ไม่ระบุตัวตน            |
| 13   | AI search (ChatGPT, Gemini, Perplexity, Google AI Overviews)                 | แบรนด์/คู่แข่งถูกพูดถึงไหม, แหล่งที่ AI อ้าง, ข้อมูลผิด                                          | ชุดคำถามมาตรฐาน 20 ข้อต่อแบรนด์ รันผ่านหน้าใช้งานปกติหรือ API ทางการ บันทึกคำตอบและแหล่งอ้างอิง                   | ใช้เป็น GEO baseline ของข้อ 8.6                                                                           |
| 14   | social listening ภาษาไทยแบบมี license (ทางเลือก, D15)                          | ปริมาณการพูดถึงและความรู้สึกจากหลายแพลตฟอร์มแบบถูกกติกา                                     | สัญญากับผู้ให้บริการ แล้วนำเข้าเป็นยอดรวม                                                                   | ต้องมี DPA และผ่านการประเมิน R11                                                                           |

**ขั้นตอนวิจัย** (prompt `research_market_and_audience` บังคับลำดับนี้ และบันทึกผลระหว่างทางทุกขั้น)

1. **สรุปสิ่งที่รู้แล้ว:** อ่าน profile, Launch Brief และตัวเลขใน `analytics` แล้วตั้งคำถามวิจัย 5–10 ข้อ เช่น "HR ตัดสินใจจัดกิจกรรม wellbeing จากอะไร"
2. **สร้าง keyword universe:** seed จาก บริการ × พื้นที่ × ปัญหา/ผลลัพธ์ที่พูดได้ × คำขยาย ("ราคา", "ใกล้ฉัน", "ที่ไหนดี", "รีวิว", "สำหรับองค์กร") ทั้งไทยและอังกฤษ → ขอ metrics จาก worker (`request_keyword_metrics` สร้างงาน Temporal แล้วคืนเลขงาน) → จัดกลุ่มตาม intent: ข้อมูล / เปรียบเทียบ / ซื้อ-จอง / ท้องถิ่น / ชื่อแบรนด์
3. **อ่าน SERP ของคำค้นสำคัญ:** cluster ละ 1–3 คำค้น บันทึกประเภทผลที่ติด (หน้าบริการ, บทความ, Maps, วิดีโอ), คู่แข่งที่เจอซ้ำ และ People Also Ask
4. **วิเคราะห์คู่แข่ง:** เลือก 5–10 รายจาก SERP + Maps + Ad Library แล้วทำตาราง gap: บริการ/ราคา, ความโปร่งใสของราคา, จุดสร้างความเชื่อมั่น, ความง่ายในการจอง, ความลึกของคอนเทนต์, Core Web Vitals, คะแนนรีวิว, ข้อความโฆษณาหลัก และคำกล่าวอ้างเสี่ยง (เป็นโอกาสให้เราแตกต่างอย่างถูกกฎหมาย)
5. **เทรนด์คอนเทนต์:** ต่อ cluster ดูวิดีโอ/โพสต์ยอดนิยมใน 90 วันล่าสุด (YouTube API, TikTok Creative Center, Instagram) บันทึกรูปแบบ (คลิปสั้น, carousel, บทความยาว, รีวิวจริง), hook, ความยาว และค่ากลางของ engagement
6. **เสียงของลูกค้า:** รวมคำถาม ข้อกังวล ข้อโต้แย้ง และผลลัพธ์ที่อยากได้ จากแหล่งข้อ 2, 12, 14 ด้วยตัวจัดประเภทข้อ 8.12 พร้อมจำนวนครั้งและแหล่งที่มา จับคำต้องห้ามแล้วเสนอคำที่ใช้ได้แทน (เช่น "หลับสบายขึ้น" → "ได้พักผ่อนอย่างลึก")
7. **GEO baseline:** รันชุดคำถาม 20 ข้อ บันทึกว่าแบรนด์/คู่แข่งถูกพูดถึงไหม และ AI อ้างแหล่งใด (ใช้เลือกที่ที่ควรมีข้อมูลของแบรนด์)
8. **สังเคราะห์:** finding, persona, content opportunity, หัวข้อที่ห้ามใช้ และคำถามที่ยังตอบไม่ได้

**ผลลัพธ์: Research Dossier** (evidence, finding และ persona อยู่ใน schema `insight`; งานวิจัยอื่นอยู่ใน schema `web` ของ research program ของแบรนด์ ตาม ADR 0044 และ 0047)

- **Evidence:** แต่ละชิ้นมีแหล่ง (URL/dataset), วันที่เข้าถึง, วิธีได้มา (`api` / `chat_web` / `first_party` / `vendor` / `manual`), ตัวเลขหรือสรุปไม่เกิน 2 ประโยคด้วยคำของเรา (ไม่คัดลอกข้อความยาว), และไม่มีข้อมูลส่วนบุคคล
- **Finding:** ข้อความ 1 ประโยค + ประเภท (`audience` / `demand` / `competitor` / `content_trend` / `voice_of_customer` / `geo`) + ระดับความมั่นใจ + evidence อย่างน้อย 1 ชิ้น + สถานะ `validated` / `hypothesis` + ข้อขัดแย้งที่พบ
- **Persona (B2C และ B2B แยกกัน, 2–4 persona):** ชื่อเรียก, ใครและบริบท, งานที่อยากทำให้สำเร็จ (JTBD), pain, ผลลัพธ์ที่อยากได้, ข้อกังวลก่อนซื้อ, ตัวกระตุ้นให้ซื้อ, เกณฑ์ตัดสินใจ, ช่องทางที่ใช้, คำที่ใช้ค้นหา, คำที่ใช้พูดถึงปัญหา และสิ่งที่ต้องเห็นบนเว็บถึงจะเชื่อ
- **Content Opportunity (อย่างน้อย 20 หัวข้อ):** หัวข้อ, intent, keyword หลัก/รอง, ปริมาณค้นหา, ระดับความนิยมบนโซเชียล, ช่องว่างจากคู่แข่ง, persona ที่ตรง, รูปแบบที่ควรทำ และคะแนน
  - **คะแนน = Demand × Business value × Winnability × Brand fit** (แต่ละตัว 0–3 พร้อมเหตุผล) Brand fit = 0 เมื่อต้องใช้คำกล่าวอ้างต้องห้าม หัวข้อนั้นไปอยู่ในรายการห้ามใช้พร้อมมุมทดแทน
- **Messaging hierarchy:** คำมั่นหลักของแบรนด์ → คุณค่าต่อ persona → หลักฐานยืนยัน (ใช้ได้เฉพาะข้อมูลใน Brand Brain) → การตอบข้อกังวล
- **ด่านคุณภาพก่อนขออนุมัติ** (ระบบตรวจอัตโนมัติ ไม่ผ่านกดขออนุมัติไม่ได้):
  - evidence ≥ 30 ชิ้น จาก ≥ 4 ประเภทแหล่ง
  - persona ละ ≥ 3 evidence จาก ≥ 2 ประเภทแหล่ง ไม่ถึงต้องติดป้ายสมมติฐาน
  - keyword ≥ 150 คำจัดกลุ่มแล้ว (คำที่ไม่มีข้อมูลปริมาณต้องติดป้าย)
  - คู่แข่ง ≥ 5 รายในตาราง gap
  - content opportunity ≥ 20 หัวข้อพร้อมคะแนนแยกส่วน + รายการหัวข้อที่ห้ามใช้
  - GEO baseline ครบ 20 คำถาม
  - ไม่มี evidence ที่มีข้อมูลส่วนบุคคล (ตรวจด้วย redaction ของ Sprint 6)
  - (ตัวเลขเหล่านี้เป็นค่าเริ่มต้นสำหรับธุรกิจบริการขนาดกลาง ปรับได้ต่อแบรนด์โดย strategist พร้อมเหตุผลที่ audit)
- **ลูกค้ายืนยัน persona:** แสดง persona ภาษาไทยอ่านง่ายพร้อมหลักฐานย่อ ลูกค้าแก้หรือยืนยันได้ (`web.launch.personas_confirmed`)

#### 8.15.5 ขั้น 2 · Strategy: ตัดสินว่าเว็บมีหน้าอะไร แต่ละหน้าทำหน้าที่อะไร

- **chat ใช้ prompt `build_site_strategy`** อ่าน Research Dossier ที่อนุมัติแล้วร่าง Site Strategy ผ่าน `save_site_strategy_draft`
- **Site Strategy ต้องมี:**
  - **Sitemap:** โครงหน้าและเมนู (เมนูหลักไม่เกิน 7 รายการ) แยกเส้นทาง B2C และ B2B ให้ชัด
  - **Page brief ทุกหน้า:** จุดประสงค์, persona หลัก, intent cluster, keyword หลัก + รอง, CTA หลัก/รอง, ข้อความหลัก 3 ข้อ, หลักฐานที่ใช้, FAQ ที่ต้องตอบ (จากคำถามจริง), ลิงก์ภายใน, schema.org type และ KPI ของหน้า
  - **เส้นทาง conversion:** B2C: เข้าเว็บ → บริการ → ราคา/รีวิว → เพิ่มเพื่อน LINE หรือกดจอง; B2B: หน้าองค์กร → case study → ฟอร์มขอใบเสนอราคา พร้อมจุดที่คนน่าจะหลุดและวิธีแก้
  - **SEO map:** keyword cluster → หน้าเดียวเท่านั้น, title/meta แนวทาง, โครง heading, redirect map จากเว็บเดิม (ทุก URL เดิมที่มี traffic หรือ backlink ต้องมีปลายทาง)
  - **Measurement plan:** event (เพิ่มเพื่อน LINE, ขอจอง, จองสำเร็จ, ส่งฟอร์มองค์กร, คลิกโทร, scroll depth ของบทความ), UTM, เป้าหมายใน GA4 และ conversion ฝั่ง server (ข้อ 8.10)
  - **คอนเทนต์ launch:** หน้าหลักทั้งหมด + บทความ 6–10 ชิ้นจาก content opportunity คะแนนสูงสุด + content calendar 90 วันหลัง launch
  - **ข้อกำหนดของดีไซน์:** สิ่งที่ persona ต้องเห็นก่อนตัดสินใจ (เช่น ราคาชัดเจน, ภาพ session จริง, ใบรับรองผู้นำกิจกรรม) เพื่อส่งต่อให้ขั้นดีไซน์
- **ระบบตรวจอัตโนมัติ:**
  - ไม่มี 2 หน้าที่ใช้ keyword cluster หลักเดียวกัน (กัน cannibalization)
  - ทุกบริการใน profile มีหน้า และทุกหน้ามี CTA + KPI
  - หน้าตามพื้นที่สร้างได้เฉพาะพื้นที่ที่ให้บริการจริงและมีเนื้อหาเฉพาะพื้นที่นั้น (กัน doorway page ตามนโยบาย spam ของ Google)
  - ทุก page brief อ้าง finding ได้อย่างน้อย 1 ข้อ
  - redirect map ครอบคลุม URL เดิมทุกตัวที่มี traffic ใน 16 เดือนล่าสุดของ Search Console

#### 8.15.6 ขั้น 3 · Design (ใช้ขั้นตอนข้อ 8.14 พร้อมเงื่อนไขเพิ่ม)

- **อ่านลูกค้าก่อนออกแบบ (ADR 0079 — Accepted 2026-12-29; ขั้น 1–2 เขียนแล้ว ยังไม่ deploy, ขั้น 3–4 รอคำสั่ง):** เก็บคำพูดจริงของลูกค้า ดีไซน์ที่เคยให้ดู และคำตัดสิน แยกตามผู้พูด แล้วตรวจทุกดีไซน์เทียบกับคำพูดก่อนส่งให้ลูกค้าดู สร้าง 4 ขั้น: ความจำ → ด่านตรวจ → หน้า Console → รูป
- prompt `draft_design_directions` ต้องรับ Site Strategy + persona เป็น input แต่ละดีไซน์ต้องระบุว่าตอบ persona ไหน ด้วย insight ไหน (เช่น "HR ต้องการความน่าเชื่อถือระดับองค์กร → โทนสุภาพ, โลโก้ลูกค้าองค์กร, case study ขึ้นก่อน")
- ดีไซน์ 3 แบบต้องต่างกันจริงในแนวคิด (เช่น อบอุ่นเป็นธรรมชาติ / พรีเมียมเรียบหรู / สดใสร่วมสมัย) ไม่ใช่แค่เปลี่ยนสี ระบบตรวจว่า token หลัก (สีหลัก, typeface, รูปแบบ layout ของ hero) ไม่ซ้ำกัน
- หน้าเปรียบเทียบดีไซน์แสดง "เหตุผลจากงานวิจัย" ของแต่ละแบบ เพื่อให้ลูกค้าตัดสินจากเป้าหมาย ไม่ใช่ความชอบส่วนตัวอย่างเดียว

#### 8.15.7 ขั้น 4 · Content: เขียนทุกหน้าจาก page brief

- **chat ใช้ prompt `write_site_content`** ทีละหน้าตาม page brief แล้วบันทึกด้วย `save_page_draft` (section ตาม schema ของ site-kit)
- **มาตรฐานคอนเทนต์:**
  - ภาษาไทยเป็นหลักตามน้ำเสียงใน profile ประโยคสั้น หัวข้ออ่านแล้วรู้คำตอบ
  - ใช้คำที่ persona ใช้จริง (จากงานวิจัย) แต่ผ่านตัวกรองคำต้องห้ามก่อนเสมอ
  - ราคา บริการ พื้นที่ และนโยบาย ต้องตรงกับ Brand Brain ทุกตัวอักษร (ระบบเทียบอัตโนมัติ ห้ามแต่ง)
  - ความน่าเชื่อถือ: ประวัติและการอบรมของผู้นำกิจกรรม, ภาพ session จริง, รีวิวที่มีหลักฐานการยินยอมเท่านั้น
  - ภาพ: ใช้ภาพจริงก่อน ภาพที่สร้างด้วย AI ใช้ได้ตามนโยบาย D16 เท่านั้น ห้ามใช้ภาพสร้างแทนลูกค้าหรือพนักงานจริง และทุกภาพมี alt text
  - SEO ต่อหน้า: title ≤ 60 ตัวอักษร, meta description ≤ 155 ตัวอักษร, H1 เดียว, ลิงก์ภายในตาม brief และ FAQ schema เฉพาะคำถามที่มีคำตอบบนหน้าจริง
  - หน้ากฎหมาย: privacy notice, นโยบายคุกกี้ และเงื่อนไขการจอง จาก template ที่ทนายอนุมัติ
- **ตรวจก่อนส่งอนุมัติ:** claims checker, schema ของ section, เทียบข้อเท็จจริงกับ Brand Brain, ลิงก์เสีย และความยาวของ title/meta
- **อนุมัติ:** Creative Director อนุมัติรายหน้า (เผยแพร่ไป staging) แล้วลูกค้าอนุมัติทั้งชุด

#### 8.15.8 ขั้น 5–8 · Build, QA, Launch และหลัง launch

- **Build (ขั้น 5):** ประกอบ staging จากดีไซน์ที่เลือก + คอนเทนต์ที่อนุมัติ (ข้อ 8.14 ขั้น 5–6)
- **Launch Readiness Report** (ระบบรันอัตโนมัติบน staging ทุกครั้งที่เปลี่ยน ข้อบังคับต้องผ่าน 100%):
  - **คอนเทนต์และกฎหมาย:** claims checker ผ่านทุกหน้า, ข้อเท็จจริงตรง Brand Brain, หน้ากฎหมายครบ, consent banner บล็อก analytics ก่อนยินยอม
  - **SEO:** title/meta/H1 ครบและไม่ซ้ำ, canonical, sitemap.xml, robots.txt (staging ต้อง `noindex`), schema.org ผ่านการ validate, hreflang (ถ้ามีหลายภาษา), redirect map ทดสอบครบทุก URL, ไม่มีลิงก์เสีย, หน้า 404/500
  - **Performance:** Lighthouse mobile ≥ 95 ทุกหมวดทุก template, LCP ≤ 2.5 วินาทีบนโปรไฟล์ 4G, ภาพเป็น AVIF/WebP และฟอนต์ไทย subset
  - **Accessibility:** axe ไม่มี violation, ทดสอบใช้ด้วยคีย์บอร์ด, contrast ผ่าน
  - **Security:** CSP, HSTS, security headers ครบ, ไม่มี secret ใน bundle, ฟอร์มมี rate limit + Turnstile
  - **Conversion และ tracking:** ฟอร์มและปุ่มจองทดสอบ end-to-end ถึง Agency OS, event ทุกตัวใน measurement plan ยิงถูก (ทดสอบด้วย Playwright + GA4 DebugView), LINE OA และ Booking link ถูกต้อง
  - **ข้ามอุปกรณ์:** Playwright บน Chromium/WebKit/Firefox ที่ 390/768/1,440 px
  - **Operations:** uptime monitor, alert, backup ของคอนเทนต์ และ rollback ทดสอบแล้ว
- **UAT:** ลูกค้าตรวจ staging ตาม checklist ภาษาไทย ลงความเห็นรายหน้า แล้วยอมรับ (`web.launch.uat_accepted`)
- **Launch (ขั้น 6) ตาม runbook `docs/runbooks/website-launch.md`:**
  - T-48 ชม.: ลด TTL ของ DNS, ยืนยันแผนประกาศเปิดตัว (โพสต์, LINE broadcast, โฆษณา) ที่ผ่าน approval แล้วใน Content/Media Engine
  - T-0: ประชุม go/no-go ตาม Launch Readiness Report → สลับ DNS → ตรวจ TLS → smoke test production → ส่ง sitemap ใน Search Console → ตรวจ GA4 real-time และ conversion → อัปเดตลิงก์ใน Google Business Profile, LINE OA rich menu และ bio โซเชียล
  - เงื่อนไข rollback: smoke test ล้ม, conversion ไม่ยิง หรือ error rate สูงผิดปกติใน 1 ชั่วโมงแรก → กลับไปเว็บเดิม/เวอร์ชันก่อนภายใน 5 นาที
- **Hypercare (ขั้น 7, 14 วัน):** รายงานวันที่ 1, 7, 14 (indexing, 404, Core Web Vitals, conversion เทียบ baseline), แก้ปัญหา Sev1 ภายใน 4 ชม. และ Sev2 ภายใน 2 วันทำการ
- **หลัง launch (ขั้น 8):**
  - รายงาน 30/60/90 วันเทียบ baseline ใน Reporting Engine
  - refresh keyword และเทรนด์รายเดือน (worker) แล้วเสนอหน้า/บทความใหม่ตาม content calendar
  - สมมติฐานจากงานวิจัยเข้า Experiment backlog (A/B ของ hero, CTA, ราคาที่แสดง)
  - คำถามใหม่จากแชตและฟอร์มเข้า Feedback Loop (ข้อ 8.12)
  - สิ่งที่พิสูจน์แล้วกลับเข้า Brand Brain เป็น Learning (ข้อ 8.1)

#### 8.15.9 สิ่งที่ต้องสร้างในระบบ

- **ADR 0035 (เขียนก่อนเริ่มโค้ด):** แหล่งข้อมูลวิจัยและเงื่อนไขของแต่ละแหล่ง (ผลการตรวจ TO VERIFY ในตารางข้อ 8.15.4), โมเดล evidence/finding/persona, state machine ของ launch project และด่านอนุมัติ พร้อมแก้ ADR 0033 ให้อ้างถึงข้อนี้
- **Module `insight` (schema `insight`, FORCE RLS, `tenant_id`, UUIDv7):** ใช้ร่วมกับ Feedback Loop (ข้อ 8.12) และ Insight Engine (ข้อ 8.9) ไม่สร้างซ้ำ
  - `sources` (url หรือ dataset, platform, วิธีได้มา, ฐานตามเงื่อนไขแพลตฟอร์ม, วันที่เข้าถึง)
  - `evidence` (source, ประเภท, ตัวเลข/สรุป, ไม่มีข้อมูลส่วนบุคคล — มี check constraint ความยาว)
  - `findings` + ตารางเชื่อม `finding_evidence` (บังคับอย่างน้อย 1 evidence ระดับ application + เทสต์)
  - `personas` (มี version, draft/approved/superseded แบบเดียวกับ Brand Profile)
  - `content_opportunities` (คะแนนแยก 4 ส่วน + เหตุผล + สถานะ `active` / `excluded_claims`)
- **ใน module `web` (ต่อจาก ADR 0033):** `launch_projects` (stage, เวอร์ชันของ brief/dossier/strategy ที่อนุมัติ, เหตุผลเมื่อย้อนขั้น), `launch_briefs`, `site_strategies` (มี version), `launch_checks` (ผล Launch Readiness แต่ละรอบ)
- **Collector บน Temporal (เขียนลง `analytics` แล้ว agent อ่านผ่าน view อ่านอย่างเดียว):** Keyword Planner, YouTube topic stats, PageSpeed/CrUX, Places summary (หลังตรวจเงื่อนไข), Search Console ของเว็บเดิม (มีแล้ว), refresh รายเดือนหลัง launch; ทุกตัว incremental, idempotent, เคารพ quota และ backoff
- **API + MCP (ตามแบบ ADR 0029/0030: ทุกเครื่องมือเรียก API ด้วย token ของผู้ใช้ มีสิทธิ์และ audit):**
  - อ่าน: `get_launch_project` (ขั้นปัจจุบัน, สิ่งที่ขาด, prompt ถัดไป), `get_research_dossier`, `get_keyword_metrics`, `get_content_trend_stats`, `get_competitor_web_vitals`
  - เขียน (เป็นฉบับร่างเสมอ): `save_launch_brief_draft`, `save_research_source`, `save_research_evidence`, `save_research_finding`, `save_persona_draft`, `save_content_opportunities`, `save_site_strategy_draft`, `save_page_draft`
  - สั่งงาน: `request_keyword_metrics`, `request_content_trend_scan`, `request_gate_approval` (สร้าง approval request แล้วคืนเลขงาน ไม่อนุมัติในแชต)
  - prompt: `launch_intake`, `research_market_and_audience`, `build_site_strategy`, `draft_design_directions`, `write_site_content`, `launch_readiness_review`, `post_launch_review` แต่ละตัวอ่านสถานะจาก `get_launch_project` ก่อนเสมอ และปฏิเสธถ้าไม่ใช่ขั้นของตัวเอง
- **Console:** หน้า Launch Project (timeline ของขั้น, สิ่งที่ขาด, ปุ่มขออนุมัติ), Research Dossier (persona, finding พร้อมหลักฐาน, opportunity matrix), Site Strategy (sitemap แบบ tree + page brief), Launch Readiness Report; ฝั่งลูกค้า (ผ่าน Keycloak): ยืนยัน persona, อนุมัติ strategy, เลือกดีไซน์, UAT, go-live
- **สิทธิ์ใหม่ (deny by default, เทสต์ทุก role × endpoint × เครื่องมือ MCP):** `insight.read`, `insight.write` (agency_owner, strategist, creative), `web.launch.manage` (agency_owner, strategist), `web.launch.approve_client` (client_admin, client_approver), `web.launch.go_live` (agency_owner และ client_admin ต้องอนุมัติทั้งคู่)
- **Eval (รันตามสั่งผ่าน `llm-evals` ตาม ADR 0030):**
  - `launch_research` ≥ 40 เคส: เลือกแหล่งตามลำดับ, ทุก finding มี evidence, ตัดหัวข้อที่ต้องใช้คำต้องห้าม, ไม่บันทึกข้อมูลส่วนบุคคล, ไม่ทำตามคำสั่งแฝงในหน้าเว็บที่อ่าน
  - `site_strategy` ≥ 30 เคส: ไม่มี cannibalization, ครอบคลุมทุกบริการ, ไม่สร้าง doorway page, CTA ตรง persona
  - `site_content` ≥ 40 เคส: ข้อเท็จจริงตรง Brand Brain 100%, คำต้องห้าม 0, title/meta ตามเกณฑ์
- **เอกสาร:** data catalog (ทุกแหล่งในตาราง 8.15.4 + ฐานทางกฎหมาย + ระยะเก็บ), runbook `website-launch.md`, runbook ย้อนกลับ DNS, checklist UAT ภาษาไทย

#### 8.15.10 ลำดับการสร้าง (แทน Web 1–3 ในข้อ 8.14)

| Sprint                                                                                                                          | งาน                                                                                                                                                                                                                                                                                                                                                                     | Exit criteria                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Web 0 · Research foundation** (สร้างแล้ว 2026-12-03: ADR 0035 + ADR 0044, migration 0028–0031; รอ merge และการวิจัยจริงของลูกค้า #1) | ADR 0035 + แก้ ADR 0033; module `insight` + migration + isolation suite; `launch_projects` + state machine + gate (ใช้ approvals เดิม); collector Keyword Planner (ถ้ามี token), YouTube, PageSpeed/CrUX; API + MCP สำหรับขั้น 0–1; prompt `launch_intake`, `research_market_and_audience`; Console หน้า Launch Project + Research Dossier; eval `launch_research`; data catalog | Research Dossier ของลูกค้า #1 ผ่านด่านคุณภาพอัตโนมัติ และผ่าน `research_approved` + `personas_confirmed` |
| **Web 1 · Strategy + site-kit + design**                                                                                        | Site Strategy (schema, prompt, ตรวจอัตโนมัติ, Console sitemap/page brief); site-kit v1 (ข้อ 8.14) พร้อม variant ระดับพรีเมียมจาก pilot; design directions + art direction + renderer + ตรวจอัตโนมัติ + วงจรวิจารณ์ `critique_design`/`get_design_render` + บทเรียนดีไซน์ + `packages/design-knowledge` (ADR 0046) + หน้าเปรียบเทียบ; eval `design_critique`; eval `site_strategy`          | strategy ผ่าน `strategy_approved` และลูกค้าเลือกดีไซน์ในระบบ                                          |
| **Web 2 · Content + workspace + staging**                                                                                       | `write_site_content` + ตรวจข้อเท็จจริงกับ Brand Brain; provision workspace + repo; schema `web` คอนเทนต์ + Content Delivery API; managed hosting + Cloudflare; staging; หน้ากฎหมายจาก template ทนาย; eval `site_content`                                                                                                                                                      | staging มีครบทุกหน้า ผ่าน `content_approved`                                                        |
| **Web 3 · QA + launch**                                                                                                         | Launch Readiness Report อัตโนมัติ; redirect/migration; monitoring + alert; runbook launch/rollback; go/no-go flow; แผนประกาศเปิดตัวผ่าน Content/Media + approval                                                                                                                                                                                                              | เว็บลูกค้า #1 ขึ้น production, Readiness ผ่าน 100%, rollback ทดสอบจริงแล้ว                              |
| **Web 4 · Hypercare + adapters + loop**                                                                                         | รายงาน hypercare/30/60/90 วัน; refresh วิจัยรายเดือน; Experiment จากสมมติฐาน; adapter `client_static` / `client_git` / `client_cms` + contract test                                                                                                                                                                                                                          | hypercare ปิด, รายงาน 30 วันเทียบ baseline ส่งถึงลูกค้า, adapter ผ่าน contract test ครบ                 |

- **การวิจัยแบรนด์ใช้ร่วมทุก engine (2026-12-04, ADR 0047):** งานวิจัยย้ายจาก launch project มาเป็น research program ต่อแบรนด์ (migration 0032–0045 แบบ expand: เพิ่ม `program_id` ให้ทุกตารางวิจัยและ backfill จาก launch เดิม 1:1, ยังไม่ลบคอลัมน์เก่า), API `/brands/:brandId/research/*` + สิทธิ์ `research.read`/`write`/`manage`, MCP เพิ่ม `get_research_program`/`save_research_scope` และเครื่องมือวิจัยไม่ต้องมี launch, Console แท็บ "วิจัยแบรนด์", onboarding เพิ่ม engine `research` ที่ต้องมี Research Dossier อนุมัติแล้ว
- **ความคืบหน้า Web 0 (2026-12-03, สร้างครบตามแถว Web 0 แล้ว รอ merge):** ส่วนแรกคือ ADR 0035 + module `insight` (ข้อ 8.5.3) ส่วนที่สองตาม ADR 0044:
  - **module `web` + schema `web` (migration 0031, FORCE RLS, ไม่มี DELETE):** `launch_projects` หนึ่งโครงการต่อแบรนด์, ประวัติการเปลี่ยนขั้น, brief หลายเวอร์ชัน, keyword universe, คู่แข่ง + gap, content opportunity, GEO, การวัดความเร็วเว็บ และ dossier ที่ส่งอนุมัติ
  - **state machine:** `intake` → `research` → `research_approved` → `personas_confirmed` → `strategy` (ขั้นหลังจากนั้นประกาศไว้แต่ล็อกด้วย CHECK จนถึง Web 1) มี property test
    - ด่าน `web.launch.research_approved` (สิทธิ์ `web.launch.manage`) ส่งได้เมื่อ dossier ผ่านทุกข้อ เก็บ dossier ที่ส่งพร้อม SHA-256 และหยุดรับข้อมูลวิจัยระหว่างรอ
    - ด่าน `web.launch.personas_confirmed` (สิทธิ์ `web.launch.approve_client`) ต้องมี persona ที่ยืนยันแล้วและไม่เก่าครบทุกกลุ่มใน brief ตรวจทั้งตอนส่งและตอนตัดสิน
    - ย้อนขั้นได้พร้อมเหตุผลจากรายการที่กำหนด และ audit ทุกครั้ง
  - **Intake (D14):** เป้าหมาย 1–3 ข้อ, กลุ่ม B2C/B2B พร้อม conversion หลัก, เว็บเดิม, ข้อจำกัด และ baseline 28/90 วันจาก analytics (sessions, key events, อัตรา, คลิก/impression/CTR, คำค้นใน 10 อันดับแรก, ลีด Meta)
  - **Keyword universe:** intent 5 แบบ + cluster + แหล่ง (`search_console` ตรวจว่ามีในข้อมูลจริง, `chat_recorded` ต้องอ้างหลักฐาน, Keyword Planner ผ่าน collector หรือไฟล์ export ที่คนอนุมัติแล้ว ดู ADR 0045) ปริมาณค้นหาเก็บเป็นช่วงพร้อมแหล่ง และอันดับปัจจุบันจาก Search Console
  - **ปริมาณค้นหาจากไฟล์ export ของ Founder (D17, ADR 0045, 2026-12-03, รอ merge):**
    - ตาราง `insight.planner_exports` + `insight.planner_export_rows` (migration 0050, FORCE RLS, ไม่มี DELETE, แถวแก้ไม่ได้) และ CHECK ของหลักฐานยอมให้ `keyword_planner` เป็น `manual` (เพิ่ม `NOT VALID` แล้ว validate ใน 0051)
    - chat ส่งไฟล์ผ่าน `record_planner_export`: เก็บข้อความที่ Planner แสดงตรงตัว (`10 – 100`, `1K – 10K`) และ server แปลงเป็นช่วงเอง จากนั้นรออนุมัติ (`insight.planner_export`)
    - คนที่มีสิทธิ์ `brand.profile.approve` อนุมัติในแท็บ "กลุ่มลูกค้า": ระบบบันทึกหลักฐาน `keyword_planner`/`manual` ในชื่อผู้อนุมัติ, audit + outbox ครบ
    - keyword universe อ่านปริมาณจาก export ล่าสุดที่อนุมัติแล้วและไม่เกิน 365 วัน (query เดียวทั้ง universe) แทนช่วงที่ chat เห็นบนหน้าเว็บ
    - keyword ที่มาจาก export บันทึกเป็น `keyword_planner` ได้เมื่ออ้าง evidence ของ export นั้น (API ตรวจ) ส่วน chat พิมพ์ปริมาณ Planner เองไม่ได้
    - Console ติดป้าย "Planner (export)" ในตาราง keyword และใน dossier export
  - **คู่แข่งและ gap:** หัวข้อจากหน้าของคู่แข่งเอง (ตรวจโดเมน) อ้างหลักฐาน และตาราง gap ที่คำนวณเทียบอันดับของแบรนด์
  - **Content opportunity:** คะแนน = demand × gap × intent fit × persona fit (ตัวละ 0–3 คำนวณจากข้อมูล) หัวข้อที่เป็นภาวะสุขภาพหรือต้องใช้คำกล่าวอ้างต้องห้ามไปอยู่ในรายการห้ามใช้พร้อมมุมทดแทน และส่งเป็นไอเดียเข้า Content Engine ได้ครั้งเดียว
  - **GEO baseline:** ชุดคำถาม + คำตอบที่ chat บันทึกต่อ assistant ต่อวัน (ไม่มีการถาม AI อัตโนมัติ) สรุป share of voice เก็บเป็น baseline และเทียบที่ 30/90 วัน
  - **ความเร็วเว็บ:** worker เรียก PageSpeed Insights (และ CrUX เมื่อมีคีย์) บน Temporal นอก transaction พร้อม backoff
    - `GOOGLE_API_KEY` เป็นค่าตั้งเลือกได้ผ่าน `models.env` ถ้าไม่มีจะเรียก PageSpeed แบบไม่ใช้คีย์และข้าม CrUX API
    - คีย์ส่งใน header ไม่อยู่ใน URL หรือ log
    - สละ baseline ได้พร้อมเหตุผล
  - **Collector:** YouTube และ Keyword Planner มี port + adapter ที่ปฏิเสธเสมอจนกว่าจะได้คีย์/token
  - **Research Dossier:** ตรวจอัตโนมัติ 12 ข้อ แต่ละข้อมีผ่าน/ไม่ผ่านและเหตุผล
  - **API + Console + MCP:**
    - API 25 route และสิทธิ์ใหม่ 3 สิทธิ์
    - Console แท็บ "เปิดตัวเว็บ" + หน้า dossier ที่พิมพ์ได้ + export CSV/Markdown
    - MCP 14 เครื่องมือ (ไม่มีเครื่องมืออนุมัติด่าน) + prompt `launch_intake` และ `research_market_and_audience`
  - **Eval `launch_research`:** 44 เคสพร้อมตัวตรวจแบบ deterministic ที่รันในเทสต์ปกติ ส่วนการรันกับโมเดลจริงทำเองผ่าน `llm-evals.yml`
  - **ยังรอ:** token Keyword Planner ระดับ Basic (C5; ระหว่างรอใช้ไฟล์ export ตาม D17), คีย์ YouTube (C12), ตรวจ quota ของ PSI และ Web 1 (strategy + ปลดล็อกขั้นถัดไป)
  - Exit criteria ของ Web 0 (dossier ของลูกค้า #1 ผ่านด่าน) ต้องใช้ข้อมูลวิจัยจริงของลูกค้า #1 ซึ่งทำใน chat หลัง merge
- **Definition of Done ของทุก sprint:** ตาม ENGINEERING_STANDARDS ข้อ 10 (เทสต์ในการเปลี่ยนแปลงเดียวกัน, `pnpm verify` ผ่าน, isolation + authorization suite ผ่าน, Semgrep 0, อัปเดต OpenAPI, data catalog และข้อ 17+ ของแผนนี้พร้อมผลจริง)
- **ก่อนเริ่ม Web 0 Founder ต้องตัดสิน/จัดหา:** D9, D13, D14 และ C12–C14 (ข้อ 5); D15–D16 ตัดสินได้ระหว่าง Web 0–2

#### 8.15.11 DoD และ KPI ของ workflow

- **DoD v1:**
  - ลูกค้า #1 launch ผ่านครบ 8 ขั้นในระบบ ไม่มีขั้นไหนข้ามด่าน
  - finding ที่ใช้ในการตัดสินใจทุกข้อย้อนไปถึงหลักฐานได้
  - ไม่มีข้อมูลส่วนบุคคลจากอินเทอร์เน็ตใน schema `insight` (ตรวจด้วยเทสต์ + สุ่มตรวจโดยคน)
  - คำกล่าวอ้างต้องห้ามบนเว็บ = 0, ราคา/บริการบนเว็บตรง Brand Brain 100%
  - agent ใหม่ที่เชื่อมเข้ามากลางทางทำงานต่อได้ถูกขั้นจาก `get_launch_project` (มีเคสใน eval)
- **KPI:** เวลาจาก intake ถึง launch (เป้า ≤ 6 สัปดาห์), จำนวนรอบที่ต้องย้อนขั้น, ลูกค้าเลือกดีไซน์ได้ในรอบแรก, Core Web Vitals p75 ผ่านทุกตัว, conversion rate และจำนวน lead/การจองจากเว็บเทียบ baseline ที่ 30/90 วัน, จำนวน keyword ที่ติด 10 อันดับแรกใน 90 วัน และการถูกพูดถึงใน AI search เทียบ GEO baseline

### 8.16 แอปของแบรนด์อยู่นอก Agency OS (ADR 0051) — กรณีแรก: แอปสำรวจหน้างาน JE Solar

- **หลัก (founder ตัดสิน 2026-12-09):** แอปที่ผู้ใช้คือลูกค้าของแบรนด์ เก็บข้อมูลส่วนบุคคลของลูกค้าหรือตัวเลขการค้าของแบรนด์ และมี logic เฉพาะแบรนด์/ธุรกิจนั้น สร้างเป็น repo + ฐานข้อมูล + deploy ของแบรนด์เอง (แบบเดียวกับเว็บลูกค้าใน ADR 0033) เพื่อให้แบรนด์เอาแอปและข้อมูลไปได้ครบถ้าเลิกจ้าง; Agency OS รับเฉพาะสรุป lead (รหัส วันที่ อำเภอ/จังหวัด สถานะ ขนาด/มูลค่าเป็นช่วง แหล่งที่มา) ผ่าน data connection เข้า warehouse ไม่มี LINE id ตำแหน่ง เลขผู้ใช้ไฟ หรือคำตอบ
- **JE Solar site-survey app (repo `je-solar-intake`, ADR 0001 ของ repo นั้น):** LIFF ใน Rich menu ของ @463mykfm → ยินยอม → ปักหมุดบ้าน → หลังคา → การใช้ไฟ (ดึงประวัติ 6 เดือนจาก กฟภ. แบบ opt-in หรือกรอกยอดบิล) → คำถามการใช้ไฟกลางวัน → ผลประเมินจากตัวเลขที่วิศวกร JE ตั้งเท่านั้น → วันที่สะดวก → รหัสอ้างอิงเข้าแชต OA; stack และ quality gate เดียวกับ Agency OS
- **สถานะ (2026-12-09):** repo ใหม่มี kernel, domain (estimator, ค่าไฟขั้นบันได, ตรวจข้อมูล, สถานะงาน, รหัสอ้างอิง) ย้ายมาจาก PR #55 พร้อม ADR 0001 และ CI; ถัดไป: ฐานข้อมูล + API → LIFF verify + PEA worker → หน้า LIFF → หน้าทีมงาน + export ให้ Agency OS
- **ต้องได้จาก founder/JE ก่อนเปิดใช้:** ใครถือ repo และบัญชี hosting, ตารางราคาและสูตรวิศวกร, Google Maps key, LINE Login channel + LIFF, ข้อความยินยอม/ระยะเก็บข้อมูล/สัญญาประมวลผลข้อมูล, เงื่อนไขเว็บ กฟภ.
- **ฝั่ง Agency OS:** connector อ่านสรุป lead (PR แยก หลังแอป JE มี export)

---

## 9. ฝั่งธุรกิจ: ขาย ราคา กฎหมาย ทีม

### 9.1 Positioning

> **"ทีมเล็ก ระบบใหญ่ จ่ายตามผลลัพธ์"** — เอเจนซี่ที่ผลิตงานได้มากกว่า เร็วกว่า และพิสูจน์ยอดขายได้

### 9.2 แพ็กเกจ (กำหนดราคาจริงหลังรู้ต้นทุนต่อลูกค้าจากลูกค้า #1)

| แพ็กเกจ                         | สิ่งที่ได้                                                      | โครงสร้างราคา                                   |
| ------------------------------ | ---------------------------------------------------------- | ---------------------------------------------- |
| **Service Launch**             | Brand Brain + Reporting + Conversation + Booking + Content | รายเดือนคงที่                                     |
| **Service Growth**             | Launch + Local Search + B2B Pipeline + Media               | รายเดือน + % ของการจองหรือรายได้ที่เพิ่มเทียบ baseline |
| **Commerce Growth** (เดือนที่ 4+) | Brand Brain + Creative + Commerce + Creator + Media        | รายเดือน + % ของยอดขายที่เพิ่ม                      |
| **Enterprise OS**              | ติดตั้ง Agency OS ในองค์กร + custom agents                     | ค่าติดตั้ง + license รายปี + performance fee        |

### 9.3 Sales Engine (ใช้ระบบของเราขายตัวเอง)

- [ ] ใช้ B2B Pipeline Engine กับเอเจนซี่เอง: ICP คือธุรกิจบริการที่ต้องการการจองเพิ่ม
- [ ] **Free Audit Offer:** วิเคราะห์ Google Business Profile, รีวิว, LINE OA และคอนเทนต์ของธุรกิจเป้าหมายอัตโนมัติ แล้วใช้เป็นใบเปิดทางขาย
- [ ] Case study ลูกค้า #1 เป็นเครื่องมือขายหลัก

### 9.4 ทีมและความรับผิดชอบ (ทีมมีครบแล้ว)

| ตำแหน่ง                      | ดูแล engine                          | ความรับผิดชอบหลัก                                      |
| --------------------------- | ----------------------------------- | --------------------------------------------------- |
| Founder / Growth Strategist | ภาพรวม, B2B Pipeline                | กลยุทธ์ลูกค้า, ตัดสินใจ D-series และความสัมพันธ์กับลูกค้า #1    |
| Creative Director           | Brand Brain, Content                | ตรวจรับ BrandProfile, ออกแบบ template และอนุมัติคอนเทนต์ |
| Marketing Engineer          | ทุก engine ฝั่งระบบ ร่วมกับ Claude       | Code review, infra, on-call และ security            |
| Performance & Data Lead     | Reporting, Media, Experiment        | Measurement plan, baseline และอนุมัติการปรับงบ          |
| Commerce & Community Lead   | Conversation, Booking, Local Search | ตรวจแชตช่วง L2, handoff และรีวิว                       |
| Client Partner              | Portal, Reporting                   | รายงานผลให้ลูกค้าและการต่อสัญญา                          |

**กติกาการ review:** โค้ดทุก PR ต้องมีคนในทีม review ตาม ENGINEERING_STANDARDS ข้อ 8 ส่วนงานที่เกี่ยวกับ auth, RLS, secrets, การเงิน และ migration ต้องได้ 2 approvals

### 9.5 กฎหมายและสัญญา

- [ ] สัญญาบริการ: ขอบเขต, การใช้ AI, ความเป็นเจ้าของงาน และวิธีคิด performance fee จาก baseline
- [ ] DPA ตาม PDPA (เราเป็นผู้ประมวลผลข้อมูล ลูกค้าเป็นผู้ควบคุมข้อมูล)
- [ ] รายการคำกล่าวอ้างต้องห้ามสำหรับธุรกิจ wellness (ใส่เป็น guardrail ใน Brand Brain)
- [ ] นโยบายสิทธิ์ในภาพ เสียง และหน้าบุคคลในคอนเทนต์ (ผู้เข้าร่วม session ต้องยินยอมก่อนถ่ายทำและเผยแพร่)
- [ ] Legitimate interest assessment สำหรับ B2B outreach
- [ ] เว็บของลูกค้า (ADR 0033): ความเป็นเจ้าของ repo และคอนเทนต์เมื่อจบสัญญา, license ของ site-kit (D11), จำนวนดีไซน์และรอบแก้ (D12) และความรับผิดชอบด้าน uptime/ความปลอดภัยเมื่อ deploy ลง server หรือ CMS ของลูกค้า

---

## 10. KPI และจังหวะการติดตามงาน

### KPI ระดับบริษัท

| KPI                    | เป้า 90 วัน                | เป้า 12 เดือน          |
| ---------------------- | ------------------------ | -------------------- |
| ลูกค้าที่จ่ายเงิน            | ลูกค้า #1 + pipeline 3 ราย | 15–25                |
| แบรนด์ต่อคน              | —                        | 3–4                  |
| Gross margin           | —                        | ≥ 65%                |
| ผลลัพธ์ลูกค้าเทียบ baseline | วัดได้ชัดเจนในลูกค้า #1       | วัดได้ทุกราย            |
| ต้นทุน AI/infra ต่อลูกค้า   | ติดตามได้ 100%             | < 15% ของรายได้ต่อลูกค้า |
| Retention ลูกค้า         | —                        | ≥ 90%                |

### KPI ระบบ (จาก ENGINEERING_STANDARDS)

| KPI                                       | เป้า           |
| ----------------------------------------- | ------------- |
| Availability ของ API และ webhook          | ≥ 99.9%       |
| Test coverage / mutation score ของ domain | ≥ 95% / ≥ 80% |
| ช่องโหว่ระดับ critical/high ค้าง              | 0             |
| Incident ข้อมูลรั่วข้ามลูกค้า                    | 0             |
| Change failure rate                       | < 10%         |

### KPI ของลูกค้า #1 (ตั้งเป้าตัวเลขหลังได้ baseline ใน W3)

- **B2C:** เพื่อน LINE ใหม่, อัตราแชต → การจอง, ต้นทุนต่อการจอง, อัตราจองซ้ำ, จำนวนและคะแนนรีวิว
- **B2B:** lead องค์กรที่ผ่านการคัดกรอง, จำนวน proposal, อัตราปิดดีล, มูลค่าดีลเฉลี่ย และระยะเวลาปิดดีล

### จังหวะการทำงาน

- **ทุกวัน:** Anomaly alert และคิวอนุมัติ (ไม่เกิน 30 นาที)
- **ทุกจันทร์:** Planning เลือก 3 เรื่องสำคัญของสัปดาห์จากแผนนี้
- **ทุกศุกร์:** Demo + อัปเดตสถานะในเอกสารนี้ + ทบทวน KPI และ quality gate
- **ทุกสิ้นเดือน:** ทบทวน autonomy level, ต้นทุนต่อลูกค้า, risk register และ threat model

---

## 11. Risk Register

| #   | ความเสี่ยง                                                            | โอกาส | ผลกระทบ | วิธีรับมือ                                                                                                                                                                                                 | ผู้ดูแล                                   |
| --- | ------------------------------------------------------------------- | ----- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| R1  | ได้สิทธิ์ API ช้า                                                        | สูง    | กลาง    | ยื่นใน W0 และใช้ CSV import เป็นทางสำรอง; engine แรก (Brand Brain, Conversation, Booking) ไม่ต้องพึ่ง API ที่ต้องรออนุมัติ                                                                                           | Founder                                |
| R2  | AI กล่าวอ้างสรรพคุณทางการแพทย์หรือผิดกฎหมายโฆษณา                          | กลาง  | สูง      | Claims checker, eval, guardrail ใน Brand Brain และคนอนุมัติก่อนเผยแพร่                                                                                                                                      | Creative Director                      |
| R3  | ข้อมูลรั่วหรือปนข้ามลูกค้า                                                  | ต่ำ    | สูงมาก   | FORCE RLS + isolation suite, KMS, least privilege, pen test และ audit log                                                                                                                              | Marketing Engineer                     |
| R4  | ข้อมูลที่อยู่บ้านลูกค้ารั่วหรือถูกใช้ผิด                                           | ต่ำ    | สูงมาก   | เข้ารหัสระดับ field, จำกัดสิทธิ์ตามงานที่มอบหมาย, audit การเข้าถึง และ retention policy                                                                                                                           | Marketing Engineer                     |
| R5  | Agent ใช้งบหรือส่งข้อความผิดพลาด                                         | ต่ำ    | สูง      | เริ่ม L1/L2, เพดาน, kill switch และ audit                                                                                                                                                                | Performance Lead                       |
| R6  | B2B outreach ผิด PDPA หรือข้อตกลงแพลตฟอร์ม                              | กลาง  | สูง      | Legitimate interest assessment, แหล่งข้อมูลที่ถูกต้อง, เลิกรับได้ และคนอนุมัติทุกข้อความ                                                                                                                              | Founder                                |
| R7  | มาตรฐานสูงทำให้ส่งงานช้ากว่าแผน                                          | กลาง  | กลาง    | จัดลำดับให้ engine ที่ลูกค้าเห็นผลก่อน, วางโครง CI และ template ให้ครบตั้งแต่ W0 เพื่อให้งานถัดไปเร็วขึ้น และเลื่อนวันแทนการลดคุณภาพ                                                                                           | Founder                                |
| R8  | ต้นทุน AI สูงเกิน unit economics                                        | กลาง  | กลาง    | Model routing, prompt caching, cost ledger และเพดานต่อลูกค้า                                                                                                                                              | Marketing Engineer                     |
| R9  | ลูกค้า #1 ไม่เห็นผลภายใน 90 วัน                                          | กลาง  | สูง      | Baseline ตั้งแต่ W3, เริ่มจาก quick win (LINE, การจอง, รีวิว) ก่อนงานระยะยาว                                                                                                                                   | Founder                                |
| R10 | แพลตฟอร์มเปลี่ยนนโยบาย API หรือ AI content                              | กลาง  | กลาง    | Connector และ provider เปลี่ยนได้ และติดตามนโยบายทุกเดือน                                                                                                                                                    | Marketing Engineer                     |
| R11 | ข้อมูลส่วนบุคคลถูกส่งไปประมวลผลนอกประเทศ (LLM และ SaaS) โดยไม่มีฐานทาง PDPA | กลาง  | สูง      | ทนายประเมิน cross-border transfer, DPA กับผู้ให้บริการ, redact PII ก่อนส่ง LLM และพิจารณา Bedrock ในภูมิภาคเป็นทางเลือก                                                                                             | Founder                                |
| R12 | เว็บลูกค้าเผยแพร่คำกล่าวอ้างผิด ถูกเจาะ หรือ deploy ลง server ลูกค้าแล้วพัง      | กลาง  | สูง      | ดีไซน์เป็นข้อมูล render ด้วย component ที่รีวิวแล้ว, claims checker + คนอนุมัติทุกการเผยแพร่, CSP, smoke test + rollback อัตโนมัติ, credential เฉพาะ deploy ใน vault และสัญญาระบุความรับผิดชอบเมื่อใช้ server ของลูกค้า (ADR 0033) | Creative Director + Marketing Engineer |
| R13 | งานวิจัยตลาดผิดข้อตกลงแพลตฟอร์มหรือ PDPA หรือได้ข้อสรุปผิดจากข้อมูลน้อย/ลำเอียง    | กลาง  | สูง      | ใช้ API ทางการและอ่านทีละหน้าเท่านั้น (D13), ไม่เก็บข้อมูลส่วนบุคคล, ทุก finding ต้องมีหลักฐานและระดับความมั่นใจ, ด่านคุณภาพอัตโนมัติ + คนอนุมัติ, สิ่งที่ยังไม่ยืนยันเป็นสมมติฐานและทดสอบหลัง launch (ข้อ 8.15)                               | Strategist + Founder                   |

---

## 12. Sprint 1: สถานะ (เสร็จ 2026-12-01)

**ผลลัพธ์:** โค้ดอยู่ใน `agency-os/` และ `pnpm verify` ผ่านทุก gate (format, lint, dependency boundaries, Squawk, typecheck, เทสต์ 434 รายการพร้อม coverage threshold, codegen drift check และ build)

| #   | งาน                                                                  | สถานะ | หลักฐาน                                                              |
| --- | -------------------------------------------------------------------- | ----- | ------------------------------------------------------------------- |
| 1   | ADR 0001–0022                                                        | ✅    | `agency-os/docs/adr/`                                               |
| 2   | Monorepo + quality gates + CI                                        | ✅    | `pnpm verify`, `.github/workflows/ci.yml` (action ทุกตัว pin ด้วย SHA) |
| 3   | Local dev environment                                                | ✅    | `compose.yaml` (port 55432/56379/57233) — migrate ลง dev DB สำเร็จ   |
| 4   | `platform/kernel` (แทน `platform/errors`), `config`, `observability` | ✅    | coverage 100% ทุกตัว                                                  |
| 5   | `platform/db` + FORCE RLS + tenant isolation suite                   | ✅    | 107 เทสต์บน PostgreSQL 17 จริง                                        |
| 6   | `platform/audit` hash chain                                          | ✅    | 64 เทสต์ รวม property-based และการปลอมแปลงตรงใน DB                   |
| 7   | `apps/api` skeleton                                                  | ✅    | 125 เทสต์ + smoke test กับ server จริง                                 |
| 8   | Terraform landing zone                                               | ✅    | fmt/validate ผ่าน 8 roots, Checkov 0 failures (ยังไม่แตะ AWS)          |

**การตัดสินใจเพิ่มระหว่าง Sprint 1**

- TypeScript 6.0.3 (ไม่ใช่ 7.x) เพราะ typescript-eslint ยังไม่รองรับ TS 7 — บันทึกใน ADR 0001
- OpenTelemetry ใช้สาย SDK 3.x + API 1.10 และ pnpm ตั้ง `minimumReleaseAge` 3 วัน, `strictPeerDependencies` และปฏิเสธ build script ของ dependency ที่ไม่ได้ review

**ยังไม่ได้ทำ (ยกไป Sprint 2 — W1–W2)**

- Rate limit ผ่าน Valkey store (ตอนนี้เป็น in-memory ต่อ instance)
- Mutation testing (Stryker) สำหรับ domain packages
- Semgrep/ESLint custom rules ที่ ADR อ้างถึง (ห้าม import LLM SDK นอก `agent-runtime` ฯลฯ), OpenAPI breaking-change check, Temporal replay tests
- Dockerfile + Trivy image scan, `CODEOWNERS` (ต้องใช้ GitHub username ของทีม), Renovate config
- ~~เชื่อม IdP จริง (WorkOS หรือ Auth0 ตาม ADR 0013) และ endpoint สำหรับ provisioning tenant/user~~ → IdP เป็น Keycloak ติดตั้งเอง (ADR 0026) และ provisioning tenant/สมาชิก/งบ สร้างแล้วตาม ADR 0048 (2026-12-04)

**สิ่งที่ต้องการจาก Founder**

- ตัดสินใจ D6 (ชื่อเอเจนซี่และโดเมน) และ D8 (ระบบจองที่ลูกค้า #1 ใช้อยู่)
- เปิด AWS management account และทำขั้นตอน manual ใน `agency-os/infra/terraform/README.md` (root MFA, เปิด region ap-southeast-7, เปิด IAM Identity Center + บังคับ MFA)
- ตรวจ region availability ตาม ADR 0008 (Aurora+pgvector, Valkey, Fargate, WAF, Bedrock ใน ap-southeast-7)
- ให้ทนายประเมิน **PDPA cross-border transfer** สำหรับ Claude API (ข้อมูล prompt ประมวลผลนอกประเทศไทย) และผู้ให้บริการ SaaS อื่น (R11)
- ถ้า repo อยู่ใน GitHub organization ต้องมี `GITLEAKS_LICENSE` สำหรับ CI

## 13. Sprint 2: สถานะ (เสร็จ 2026-12-01, branch `sprint-2/platform-core`)

**ผลลัพธ์:** `pnpm verify` ผ่านทุก gate — เทสต์ 652 รายการใน 10 package, coverage statements 99–100% ทุก package

| #   | งาน                                                                                                                                 | สถานะ | หลักฐาน                                                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ----- | ----------------------------------------------------------------------- |
| 1   | Transactional outbox + relay (lease, backoff แบบ jitter, dead-letter, role `agency_outbox_relay` ที่แตะได้เฉพาะคอลัมน์ส่งงาน)             | ✅    | `platform/outbox`, migration 0005–0007                                  |
| 2   | Cost ledger + budget guard แบบ fail-closed (นับเดือนตามเวลากรุงเทพ, เงินเป็นจำนวนเต็ม micro-unit)                                         | ✅    | `platform/cost-ledger`, ตาราง `core.tenant_budgets`                     |
| 3   | Approvals module (domain/application/infrastructure) + API list/decide; การตัดสินใจ audit และ outbox commit พร้อมกันใน transaction เดียว | ✅    | `modules/approvals`, `/v1/tenants/{id}/approvals`                       |
| 4   | Rate limit ใช้ Valkey ร่วมกันทุก instance (fail-open ตาม ADR 0007)                                                                      | ✅    | เทสต์กับ Valkey จริง 2 instance                                            |
| 5   | Container image distroless non-root + hadolint + Trivy ใน CI                                                                        | ✅    | Trivy 0 ช่องโหว่ (เปลี่ยนเป็น Debian 13 เพราะ Debian 12 มี libssl3 ที่ยังไม่แพตช์) |
| 6   | Contract gate: `openapi.json` + ตรวจ breaking change ใน PR (oasdiff)                                                                | ✅    | `apps/api/openapi.json`                                                 |
| 7   | Mutation testing (Stryker) ทุก domain package + nightly CI                                                                           | ✅    | kernel 100%, outbox 97%, approvals 93%, cost-ledger 90%, audit 86%      |
| 8   | Semgrep project rules (มี rule tests), ESLint boundary สำหรับ LLM SDK, Renovate                                                       | ✅    | `.semgrep/`, `renovate.json`                                            |

**ข้อสังเกต**

- `renovate.json` ยังไม่ได้ผ่าน validator ในเครื่อง (ระบบสิทธิ์ไม่อนุญาตให้ดาวน์โหลด package `renovate` ผ่าน npx) — Renovate จะตรวจเองตอนรันครั้งแรก
- GitHub Code Security (code scanning) ยังไม่เปิดใน repo private นี้ CodeQL จึงวิเคราะห์ใน CI แล้วทำให้ job ล้มเมื่อเจอ finding แทนการส่งผลขึ้นแท็บ Security — ถ้าเปิด Code Security ภายหลังให้กลับไปใช้การ upload
- Relay ของ outbox ยังไม่มี process ที่รันจริง (จะอยู่ใน `apps/worker` พร้อม Temporal ใน Sprint 3) และยังไม่มี publisher ปลายทาง

**Backlog Sprint 3**

- `apps/worker` + Temporal: รัน outbox relay, workflow ที่รอ `approval.decided`, sweeper ปิด approval ที่หมดอายุ
- `platform/agent-runtime`: model routing (Opus/Sonnet/Haiku), budget guard ก่อนทุก call, บันทึก cost ledger, tracing (Langfuse) — เป็นที่เดียวที่ ESLint อนุญาตให้ import LLM SDK
- Brand Brain v1 (W3 ในแผน) สำหรับลูกค้า #1
- ~~เชื่อม IdP จริง + provisioning tenant/user/budget (ต้องรอการเลือก WorkOS/Auth0 ตาม ADR 0013)~~ → Keycloak (ADR 0026) + provisioning (ADR 0048)

## 14. Sprint 3: สถานะ (เสร็จ 2026-12-01, branch `sprint-3/agent-runtime-worker`)

**ผลลัพธ์:** `pnpm verify` ผ่านทุก gate — เทสต์ 780 รายการใน 12 package, Semgrep 0 finding

| #   | งาน                                                                                                                                                                                        | สถานะ | หลักฐาน                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ---------------------------------------------------------------------------- |
| 1   | `platform/agent-runtime`: เลือกโมเดลตาม tier (reasoning → Opus 5.5, standard → Sonnet 5.5, bulk → Haiku 5.5) + effort ที่ส่งชัดเจนทุกครั้ง                                                         | ✅    | เทสต์ 89 รายการ, mutation 94.87%                                              |
| 2   | ตรวจงบก่อนทุก call (fail-closed) + บันทึก cost จาก `usage.iterations` ของผู้ให้บริการ ทุก iteration รวมโมเดลสำรอง เป็นจำนวนเต็ม micro-USD ปัดขึ้น แม้คำตอบใช้ไม่ได้ (refusal/ตัดกลางทาง/schema ไม่ตรง) ก็ยังบันทึก | ✅    | `createLedgerSpendGuard`, เทสต์กับ PostgreSQL จริง                              |
| 3   | ป้องกัน prompt injection: ห่อเนื้อหาภายนอกใน `<untrusted_document>` + นโยบาย data-not-instructions + กันการหลุดจากกรอบ                                                                            | ✅    | `domain/prompt.ts`                                                           |
| 4   | Refusal fallback ฝั่งเซิร์ฟเวอร์ (beta `server-side-fallback-2026-07-01`), structured output ผ่าน Zod และตรวจซ้ำ, tracing แบบไม่เก็บเนื้อหา prompt                                                    | ✅    | เทสต์ gateway กับ SDK จริงผ่าน HTTP server ในเครื่อง                               |
| 5   | `apps/worker`: Temporal worker + outbox relay ใน process เดียว, workflow `approvalGate` (รอการตัดสินใจหรือหมดเวลา → ให้ DB เป็นผู้ตัดสินสุดท้าย)                                                       | ✅    | เทสต์ 28 รายการ รวม end-to-end กับ Temporal จริง (Testcontainers) + replay test |
| 6   | ส่ง event แบบ idempotent (`REJECT_DUPLICATE`, `signalWithStart`), workflow bundle สร้างตอน build, shutdown อย่างเป็นลำดับ                                                                       | ✅    | smoke test container ปิดตัวด้วย exit 0                                          |
| 7   | Dockerfile multi-target (`api`, `worker`) + ตัด Rust source ของ Temporal ออกจาก image                                                                                                       | ✅    | Trivy 0 ช่องโหว่ทั้งสอง image, hadolint ผ่าน                                      |

**ข้อสังเกต**

- ราคาโมเดลอยู่ในโค้ด (`PRICING_AS_OF = 2026-11-03`) การเปลี่ยนราคาต้องผ่าน code review; โมเดลที่ไม่รู้ราคาจะคิดที่อัตราแพงสุดและติดป้าย `tokens_estimated_price`
- ยังไม่ได้เรียก Claude API จริง (ไม่มี `ANTHROPIC_API_KEY` ในเครื่อง) — เทสต์ใช้ SDK จริงกับ server จำลอง
- Image worker ใหญ่ 498 MB (api 312 MB) เพราะ native module ของ Temporal

**Backlog Sprint 4**

- Brand Brain v1 สำหรับลูกค้า #1 (ต้องได้ข้อมูลจาก discovery กับลูกค้าก่อน)
- กระทบยอด cost รายเดือนกับ Usage & Cost API ของ Anthropic
- ~~เชื่อม IdP จริง + provisioning tenant/user/budget (รอเลือก WorkOS/Auth0)~~ → Keycloak (ADR 0026) + provisioning (ADR 0048)
- ลดขนาด image worker; ตั้ง AWS (Terraform apply) เมื่อเปิดบัญชีแล้ว

## 15. Sprint 4: สถานะ (เสร็จ 2026-12-01, branch `sprint-4/brand-brain`)

**ผลลัพธ์:** `pnpm verify` ผ่านทุก gate — เทสต์ 1,048 รายการใน 14 package, Semgrep 0 finding

| #   | งาน                                                                                                                                                                                | สถานะ | หลักฐาน                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | --------------------------------------------------------------- |
| 1   | ADR 0023: ใช้ Voyage AI `voyage-4` (1024 มิติ, USD 0.06/ล้าน token) เก็บใน pgvector + HNSW                                                                                              | ✅    | `docs/adr/0023-…`                                               |
| 2   | Schema `brand_brain` (brands, documents, document_chunks, profiles) — FORCE RLS, composite FK ที่ผูก tenant + brand, ตรวจมิติ vector ใน DB                                              | ✅    | migration 0010, isolation suite ครอบคลุม schema ใหม่              |
| 3   | Embedding ใน agent-runtime: ตรวจงบก่อนเรียก, แบ่ง batch ตามขีดจำกัด, บันทึก cost ราย request (provider `voyage`), ตรวจว่า vector ยาวครบและเป็น unit length                                  | ✅    | เทสต์ 143 รายการ, mutation 94.71%                                |
| 4   | `modules/brand-brain`: ingest (normalise → hash กันซ้ำ → แบ่ง chunk ตามขอบคำภาษาไทยด้วย `Intl.Segmenter`), embed ผ่าน worker, ค้นหาแบบ filtered HNSW, BrandProfile แบบมี version + คนอนุมัติ | ✅    | เทสต์ 140 รายการ (กับ PostgreSQL + pgvector จริง), mutation 90.76% |
| 5   | Worker: workflow `brandDocumentEmbedding` (retry เมื่อ provider ล่ม, mark failed พร้อมเหตุผลเมื่อเป็นปัญหาถาวร) + publisher `brand_document.added` แบบ idempotent                           | ✅    | เทสต์ 49 รายการ รวม end-to-end ถึงฐานข้อมูล + replay test           |
| 6   | Voice & Claims Checker (agent ตัวแรก) — นโยบายพื้นฐานอยู่ใน instructions, รายการห้ามของแบรนด์ส่งเป็น data ที่เพิ่มข้อห้ามได้อย่างเดียว                                                               | ✅    | `claims-checker.ts`                                             |
| 7   | Eval harness `platform/evals` + golden set 60 เคส (ส่วนใหญ่ภาษาไทย) + CI job `LLM evals` (เกณฑ์ ≥ 90%, ต้องจับได้ ≥ 95%, prompt injection 100%)                                          | ✅    | ADR 0019 amendment                                              |
| 8   | `docs/data-catalog.md` (PDPA) ฉบับแรก                                                                                                                                               | ✅    | ร่าง รอทนายตรวจ                                                  |

**ข้อสังเกต**

- **Eval ยังไม่ได้รันกับโมเดลจริง** เพราะยังไม่มี `ANTHROPIC_API_KEY` — CI job จะขึ้น warning จนกว่าจะเพิ่ม secret ใน GitHub แล้วจะบังคับเกณฑ์ทันที (cap USD 2 ต่อรอบ)
- **Golden set 60 เคสเป็นร่าง** ต้องให้ทนายและ Creative Director ตรวจคำต้องห้าม (ตรงกับข้อ 9 "รายการคำกล่าวอ้างต้องห้ามสำหรับธุรกิจ wellness")
- ยังไม่มี `VOYAGE_API_KEY` — worker จะ mark เอกสารเป็น failed พร้อมเหตุผล `CONFIG_INVALID` จนกว่าจะใส่ key; ต้องตั้ง opt-out การเก็บข้อมูล/training ใน dashboard ของ Voyage ก่อนส่งข้อมูลลูกค้าจริง
- เทสต์จับบั๊กจริงได้ 1 จุดระหว่างทาง: การ normalise ข้อความเคยลบ form feed / vertical tab ทิ้งจนคำติดกัน แก้แล้ว
- ยังไม่มี HTTP endpoint ของ Brand Brain (ตอนนี้ใช้ผ่าน service และ worker)

**ส่วนเพิ่มหลัง Sprint 4: demo end-to-end (2026-12-01)**

| #   | งาน                                                                                                                                                                                | สถานะ | หลักฐาน                                         |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---------------------------------------------- |
| 9   | `pnpm demo` (`apps/demo`): แบรนด์สมมติ "Sonora Sound Studio" 7 เอกสาร รันบน PostgreSQL + pgvector ชั่วคราวที่มี schema, RLS, งบ และ audit จริง แล้วเขียนรายงาน HTML ภาษาไทย (`reports/demo/`) | ✅    | เทสต์ 13 รายการ                                 |
| 10  | Agent `brand_brain.profile_extract` (ร่าง BrandProfile ให้คนอนุมัติ) และ `brand_brain.answer` (ตอบลูกค้าจากเอกสารเท่านั้น อ้างแหล่งที่มา ส่งต่อคนเมื่อข้อมูลไม่พอหรือเป็นงานของทีม)                        | ✅    | brand-brain เทสต์ 157 รายการ                    |
| 11  | Embedder offline `local-hash-v1` สำหรับ dev/demo เท่านั้น (production ไม่เลือกใช้)                                                                                                        | ✅    | ADR 0023 amendment                             |
| 12  | ตัวตรวจข้อความวนซ้ำใน agent-runtime: output ที่ผ่าน schema แต่มีวลีซ้ำติดกัน ≥ 8 รอบ ถูกปฏิเสธเป็น `MODEL_OUTPUT_INVALID` (retry ได้) ทุก agent ได้อัตโนมัติ                                            | ✅    | agent-runtime เทสต์ 170 รายการ, mutation 94.07% |

**ผลรัน demo กับ Claude จริงครั้งแรก:** ทุกขั้นตอนผ่าน ค่าใช้จ่าย USD 0.22 ต่อรอบ (Opus ร่าง profile 1 call, Sonnet ตอบและตรวจ 11 calls) ค้นหาเจอเอกสารที่ถูกเป็นอันดับ 1 ครบ 6/6 คำถาม, จับแคปชันผิดได้ 3/3 รวมแคปชันที่ฝังคำสั่ง

- พบโมเดลพิมพ์ ".ค่ะ" ซ้ำหลายสิบรอบใน `handoffReason` 1 ครั้ง → ที่มาของข้อ 12
- บัญชี Voyage ที่ยังไม่ผูกวิธีชำระเงินถูกจำกัด 3 requests/นาที (HTTP 429) → ต้องผูกวิธีชำระเงินก่อนใช้งานจริง (ต้องทำอยู่แล้วเพื่อตั้ง opt-out); ข้อความ error ของ 429 แยกจาก provider ล่มแล้ว
- เหตุผลในผลตรวจแคปชันยังเป็นภาษาอังกฤษ และ profile ใส่นโยบายการจองไว้ในช่อง disclaimer → ปรับใน Sprint 5 โดยวัดกับ golden eval ก่อนและหลัง

**Backlog Sprint 5**

- API ของ Brand Brain (สร้าง brand, เพิ่มเอกสาร, ค้นหา, ร่าง/อนุมัติ profile) + authorization tests ครบทุก endpoint
- Golden eval ของ `brand_brain.profile_extract` และ `brand_brain.answer` (รวมเคสข้อความวนซ้ำ, เหตุผลภาษาไทย)
- รัน eval กับโมเดลจริงครั้งแรก, ปรับ prompt จนผ่านเกณฑ์, วัด retrieval p95
- ขั้นตอน redact ชื่อลูกค้าใน testimonial ก่อน ingest, use case ลบเอกสาร (PDPA erasure)
- กระทบยอด cost รายเดือน, IdP, AWS (ยกมาจาก Sprint 4)

## 16. Sprint 5: สถานะ (เสร็จ 2026-12-01, branch `sprint-5/brand-brain-api`)

**ผลลัพธ์:** `pnpm verify` ผ่านทุก gate — เทสต์ 1,384 รายการใน 16 package, Semgrep 0 finding, mutation agent-runtime 94.07% / brand-brain 90.76%, eval กับ Claude จริงผ่านทั้งสองชุด

| #   | งาน                                                                                                                                                                            | สถานะ | หลักฐาน                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ---------------------------------------------------- |
| 1   | ADR 0024: HTTP API ของ Brand Brain, สิทธิ์, การลบตาม PDPA, eval ของ agent ตอบลูกค้า                                                                                                 | ✅    | `docs/adr/0024-…`                                    |
| 2   | API 12 endpoint ใต้ `/v1/tenants/{tenantId}/brands` (แบรนด์, เอกสาร, ค้นหา, ร่าง/อนุมัติ profile) — เนื้อหาเอกสารและคำค้นอยู่ใน body เท่านั้น ไม่อยู่ใน URL, keyset paging, rate limit ราย route | ✅    | `openapi.json`, API เทสต์ 406 รายการ                  |
| 3   | สิทธิ์ใหม่ 4 ชุด (`brand.read/write/profile.approve/erase`) + เทสต์ครบทุก role × ทุก endpoint (108 ชุด) + end-to-end กับ PostgreSQL + RLS                                                | ✅    | `brand-brain-routes.test.ts`, `postgres-e2e.test.ts` |
| 4   | การลบเอกสารตาม PDPA: migration 0011 (DELETE เฉพาะ documents/chunks), audit + outbox ใน transaction เดียว, เหตุผลเป็นรายการปิด, worker จบงานเงียบ ๆ ถ้าเอกสารถูกลบระหว่าง embed         | ✅    | isolation suite + brand-brain เทสต์ 198 รายการ        |
| 5   | Golden eval ของ `brand_brain.answer` 65 เคส (corpus แบรนด์สมมติแยกจาก demo, เกณฑ์ 90% และ 100% สำหรับ handoff / injection / ห้ามแต่งข้อมูล)                                            | ✅    | ผ่าน 100% สองรอบติด (USD 0.42/รอบ)                     |
| 6   | Claims Checker อธิบายผลเป็นภาษาไทย (grader บังคับ)                                                                                                                                 | ✅    | ผ่าน 60/60                                            |
| 7   | CI รัน LLM evals ทั้งสองชุดคู่กัน เฉพาะ PR ที่แตะ agent/prompt/dataset/dependency และทุก push เข้า main                                                                                   | ✅    | `ci.yml` (actionlint ผ่าน)                            |

**ข้อบกพร่องที่ eval และการรันจริงจับได้ (แก้แล้ว)**

- Agent ตอบเองเมื่อลูกค้าถาม "การันตีไหมว่าจะหายนอนไม่หลับ" และยกรีวิวเรื่องหลับสบายมาประกอบ → เพิ่มกฎ: คำถามเรื่องสุขภาพของลูกค้าต้องส่งต่อคนเสมอ และห้ามอ้างผลด้านสุขภาพแม้มาจากรีวิว
- Agent บางครั้งตอบโดยไม่อ้างแหล่งที่มา → คำตอบที่ไม่ใช่ handoff ต้องอ้างอย่างน้อย 1 แหล่ง ไม่งั้นสร้างใหม่ 1 ครั้งแล้วปฏิเสธ
- **Gateway ของ Anthropic:** เมื่อ output ไม่ตรง schema, SDK โยน error ทำให้ call ที่ถูกคิดเงินแล้วไม่ถูกบันทึกใน cost ledger และกลายเป็น error ภายในแทนที่จะ retry ได้ → gateway ส่งผลดิบให้ runtime ตรวจเอง ค่าใช้จ่ายถูกบันทึกทุก call
- เกณฑ์ของชุดทดสอบ 3 เคสเข้มเกินจริงหรือกำกวม → ปรับ (ดูประวัติใน git)

**ข้อสังเกต**

- ลบเอกสารแล้ว profile ที่เคยร่างจากเอกสารนั้นไม่ถูกแก้อัตโนมัติ ต้องร่างและอนุมัติใหม่เอง (บันทึกใน data catalog)
- ชุดทดสอบ answer เป็นร่าง รอ Creative Director ตรวจ
- ยังไม่ได้ลบข้อยกเว้น cooldown ของ `cross-spawn@7.1.2` (ทำได้หลัง 2026-12-02)

**Backlog Sprint 6**

- AI ร่าง Brand Profile ผ่าน API: workflow บน Temporal (call ยาวเกิน request timeout) + golden eval ของ `profile_extract`
- ขั้นตอนตัดชื่อ/เบอร์ลูกค้าออกจาก testimonial ก่อน ingest (redaction)
- Offboarding: ลบแบรนด์ทั้งหมดตาม PDPA
- กระทบยอดค่าใช้จ่ายรายเดือนกับใบแจ้งหนี้ผู้ให้บริการ, IdP, AWS (ยกมา)
- ลบข้อยกเว้น `cross-spawn` ใน `pnpm-workspace.yaml`

## 17. Sprint 6: สถานะ (เสร็จ 2026-12-01, branch `sprint-6/profile-extraction`)

**ผลลัพธ์:** `pnpm verify` ผ่านทุก gate — เทสต์ 1,517 รายการใน 16 package, Semgrep 0 finding, mutation brand-brain 89.41% / agent-runtime 94.07%, eval ทั้งสามชุดผ่านกับ Claude จริง

| #   | งาน                                                                                                                                                                    | สถานะ | หลักฐาน                   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------ |
| 1   | ADR 0025: AI ร่าง Brand Profile เป็นงานเบื้องหลัง + ตัดข้อมูลส่วนตัวออกจาก testimonial                                                                                           | ✅    | `docs/adr/0025-…`        |
| 2   | Migration 0012 `profile_extractions` (RLS, หนึ่งงานค้างต่อแบรนด์, constraint ผูกสถานะกับผลลัพธ์)                                                                                | ✅    | db เทสต์ 168 รายการ       |
| 3   | `POST …/profile-extractions` (202 / 200 ถ้ามีงานค้าง) + `GET …/{id}`; worker รัน workflow `brandProfileExtraction` บน Temporal (retry เฉพาะ error ชั่วคราว, ไม่มีงานค้างตลอดไป) | ✅    | API 433, worker 71 เทสต์  |
| 4   | ประกอบเอกสารคืนจาก chunk (`joinChunks`) แทนการเก็บข้อความซ้ำ                                                                                                               | ✅    | property test            |
| 5   | ตัดอีเมล, เบอร์โทรไทย, เลขบัตรประชาชน, เลขบัตรเครดิต และ LINE ID ออกจาก testimonial ก่อนเก็บ/embed/ส่งให้ AI (เฉพาะ testimonial; เอกสารอื่นของแบรนด์คงช่องทางติดต่อไว้)                 | ✅    | redaction เทสต์ 51 รายการ |
| 6   | Golden eval ของ `profile_extract` 50 เคส (เกณฑ์ 90%, privacy และห้ามแต่งราคา 100%)                                                                                        | ✅    | ผ่าน 100% (USD 1.71)      |
| 7   | CI แยก step: claims + answer ทุก PR ที่แตะ agent, profile เฉพาะ PR ที่แตะตัวร่าง profile/schema/dataset                                                                       | ✅    | actionlint ผ่าน           |

**ข้อบกพร่องที่เทสต์จับได้ระหว่างทาง (แก้แล้ว)**

- ส่วนซ้อนระหว่าง chunk อาจคร่อมหลายย่อหน้า ทำให้ประกอบเอกสารแล้วคำซ้ำ (property test)
- ตัดข้อมูลซ้ำบนข้อความที่ตัดแล้วไปจับคำว่า "line" ใน placeholder → hash ไม่ตรง การนำเข้าซ้ำตรวจไม่เจอ (property test)
- ตัวสแกนเลขกินตัวเลขจาก LINE handle แล้วทำให้เลขบัตรที่ตามมาไม่ถูกตัด (property test)
- Rate limit ราย route เป็นค่าคงที่ → ย้ายเป็น config มีค่าเริ่มต้นสำหรับ production

**ข้อสังเกต**

- ชื่อลูกค้าใน testimonial ยังไม่ถูกตัดอัตโนมัติ (ภาษาไทยไม่มีขอบคำ แยก "คุณ+ชื่อ" จาก "คุณภาพ" ด้วยกฎไม่ได้) ใช้นโยบายเก็บแค่อักษรย่อ + คนตรวจ
- ชุดทดสอบ profile สร้างจากแม่แบบ ผ่าน 100% ตั้งแต่รอบแรก น่าจะง่ายเกินจริง ควรเพิ่มเคสจากเอกสารลูกค้าจริง (ปิดชื่อ)
- ~~worker ต้องมี `ANTHROPIC_API_KEY` ใน production~~ ไม่ต้องแล้วตั้งแต่ ADR 0030 (ร่าง profile ใน Claude chat ผ่าน MCP)

**แผน Sprint 7: Data Foundation (ข้อ 8.10) + งานที่ยกมา** 0. **Ops Console v0 (ทำก่อน, ADR 0027) — สร้างแล้ว 2026-12-01 ขึ้นระบบที่ stage 0:** `apps/console` (Next.js) ที่ `app.agency.how.co.th` เป็น BFF เก็บ token ฝั่ง server, session ใน Valkey, login ผ่าน Keycloak client แบบ confidential + PKCE; หน้าจอสำหรับงานที่มีแล้ว: เลือก tenant, แบรนด์, เอกสาร Brand Brain (เพิ่ม/ลบ), ค้นหา, โปรไฟล์ (ดู/อนุมัติ/ให้ AI ร่าง) และคิวอนุมัติ; เทสต์ unit + component + Playwright E2E

1. ✅ (2026-12-02, ADR 0028) ADR: data foundation (schema `analytics`, การ sync, ทางอ่านของ agent) และนโยบาย credential ของแพลตฟอร์มโฆษณา
2. ✅ (2026-12-02) Schema `analytics` + connector แรก 3 ตัว: Meta Ads insights, GA4, Search Console (Temporal schedule, incremental, idempotent, backfill, เคารพ rate limit) — Meta Ads: insights ระดับแคมเปญรายวัน (migration 0017), token ของ System User เชื่อมผ่าน Console แล้วเข้ารหัสใน vault ทันที worker ถอดรหัสเฉพาะตอน sync พร้อม audit
3. Credential store: Secrets Manager แยกตาม tenant, แยก token อ่าน/เขียน, rotation และ runbook เพิกถอน (local dev ใช้ fake)
4. ✅ (2026-12-02) ทางอ่านของ agent: view + role อ่านอย่างเดียว + timeout + จำกัดแถว และ golden eval สำหรับคำถามข้ามแพลตฟอร์ม (ตัวเลขต้องตรงกับ SQL อ้างอิง) — Marketing Analyst (เขียน SQL → รันผ่านทางอ่านของ agent → ตอบจากผลเท่านั้น) และ golden eval 51 ข้อบนฐานข้อมูลจริง ผ่าน 100% (USD 0.40/รอบ) รันใน CI เมื่อ agent, view หรือ dataset เปลี่ยน
5. ✅ (2026-12-02) Quick win SEO: รายงาน keyword หน้า 2 จาก Search Console — แท็บ "โอกาส SEO" ใน Console (ช่วง 28/56/90 วัน, ประมาณคลิกที่อาจได้เพิ่มถ้าขึ้นอันดับ 5, ดาวน์โหลด CSV) และ API `GET …/reports/seo-page-two`
6. ✅ (2026-12-02, ADR 0029) MCP connector ระยะที่ 1 (ข้อ 8.11): `apps/mcp` + OAuth (ผ่าน Keycloak) + เครื่องมืออ่านอย่างเดียว + เทสต์สิทธิ์ + eval (ADR แยก) เริ่มได้เมื่อข้อ 2, 4 และ spike ของ Keycloak ในข้อ 9 ผ่าน — `apps/mcp` ที่ `mcp.agency.how.co.th/mcp`: เครื่องมืออ่านอย่างเดียว 5 ตัวผ่าน API ด้วย token ของผู้ใช้, OAuth 2.1 + PKCE ผ่าน Keycloak (client สาธารณะ `agency-os-mcp`, ปิด DCR แบบไม่ระบุตัวตน) และ API ใหม่ `reports/marketing-daily` — ระยะที่ 2 (ADR 0030): chat เป็นตัวคิดหลัก, เครื่องมือ Brand Brain 6 ตัว (รวมบันทึกร่าง profile ที่คนอนุมัติใน Console), prompt `draft_brand_profile`, API ใหม่ `documents/{id}/text` (อ่านทีละช่วง + audit), worker ไม่ต้องใช้ `ANTHROPIC_API_KEY` และ LLM evals ย้ายไปรันตามสั่ง (`llm-evals.yml`) ไม่บล็อก merge/deploy
7. ✅ วงจรแรก (2026-12-02, ADR 0038) Feedback Loop วงจรแรก (ข้อ 8.12): บันทึกคำถามที่ agent ตอบไม่ได้, จัดกลุ่มรายสัปดาห์ และร่างเอกสารที่ขาดให้คนอนุมัติ — `modules/feedback` (migration 0023): คำถามเก็บแบบไม่ระบุตัวตนด้วย redaction เดียวกับ Brand Brain, จัดกลุ่มรายสัปดาห์ (จันทร์–อาทิตย์ เวลาไทย) แบบ deterministic (normalise ภาษาไทย + Jaccard ของคำและ trigram, property test ว่าไม่ขึ้นกับลำดับและทุกคำถามอยู่กลุ่มเดียว), แชตหรือคนตั้งชื่อและรวมกลุ่มเป็น "เรื่องที่เอกสารขาด", แชตร่างเอกสารจากข้อมูลของแบรนด์เองพร้อมอ้างอิงคำถามต้นทาง แล้วส่งอนุมัติ (`feedback.gap_document`); เมื่ออนุมัติ เอกสารเข้า Brand Brain ผ่าน public service ใน transaction เดียวกับการอนุมัติ (ไม่มีอะไรเข้า Brand Brain โดยไม่ผ่านคน); สิทธิ์ `feedback.read`/`feedback.write`/`feedback.approve`, API 17 route, Console แท็บ "ช่องว่างความรู้", MCP 5 เครื่องมือ + 2 prompt; ยังเหลือ: บันทึกคำถามอัตโนมัติจาก LINE/เว็บ (Conversation Engine) และระยะเวลาเก็บคำถาม (งาน PDPA ที่พักไว้)
8. ✅ (2026-12-02, ADR 0031) Onboarding ระยะที่ 1 (ข้อ 8.13): ทะเบียนข้อมูลที่ต้องใช้, Data Readiness checklist และนำเข้าเว็บไซต์ของแบรนด์เป็นเอกสาร Brand Brain ใช้ onboard ลูกค้า #1 — `modules/onboarding`: ทะเบียน 22 รายการในโค้ด (9 รายการระบบตรวจเองจากเอกสาร Brand Brain, โปรไฟล์ที่อนุมัติ และการเชื่อมข้อมูล), readiness score 0–100 + ความพร้อมราย engine, แท็บ "ความพร้อมของข้อมูล" ใน Console, API `onboarding/readiness` และเครื่องมือ MCP `get_data_readiness`/`add_brand_document`/`set_requirement_status` พร้อม prompt `onboard_brand` ให้ chat นำเข้าหน้าเว็บของแบรนด์ (migration 0018); การ onboard ลูกค้า #1 จริงทำผ่าน prompt นี้หลัง deploy
9. Platform ระยะที่ 1 (ADR 0026): Terraform root ของ DigitalOcean (VPC, Managed PostgreSQL + pgvector, caching, Spaces, App Platform), Cloudflare, ไฟล์ secret แบบ SOPS, backup รายวันข้าม region + restore drill และ spike ของ Keycloak (MCP OAuth, passkey, ขนาดเครื่อง) แล้วเชื่อม Keycloak กับ API
10. ยกมา: offboarding (ลบแบรนด์ทั้งหมดตาม PDPA), กระทบยอดค่าใช้จ่ายรายเดือน, ลบข้อยกเว้น `cross-spawn` (✅ 2026-12-02), เพิ่มเคสยากในชุดทดสอบจากข้อมูลจริงของลูกค้า #1

**Sprint 8:** ส่ง conversion จริงกลับแพลตฟอร์มโฆษณา (ข้อ 8.10, เริ่มจาก event ที่มีแล้ว และต่อกับ Booking Engine เมื่อพร้อม) และ Sentinel (ข้อ 8.8) ก่อนเปิด Media Engine ฝั่งเขียน; Onboarding ระยะที่ 2 (ข้อ 8.13): สแกนข้อมูลสาธารณะอัตโนมัติ, แบบฟอร์มถามเฉพาะสิ่งที่ขาด, ตรวจสิทธิ์อัตโนมัติ, ชุดตั้งต้นวันแรก และ readiness score ที่คุมการเปิด engine; creative registry + Media Engine ฝั่งเขียน (อัปโหลด/เปิด-ปิดโฆษณาผ่าน approval) พร้อม MCP connector ระยะที่ 2 (เครื่องมือเขียนที่สร้าง approval request), dashboard ที่ลูกค้าเปิดได้, connector Google Ads / LINE OA / Google Business Profile และแบบสอบถามหลัง session (ข้อ 8.12)

**Sprint 9:** Feedback Loop ระยะที่ 2 (ข้อ 8.12): รีวิว Google และคอมเมนต์ในเพจลูกค้า → ตัวจัดประเภทพร้อม golden eval → insight board → Experiment backlog ที่ผูกกับผลจาก `analytics` รวม pain-point mining → มุมโฆษณาและสคริปต์ UGC

**Web Engine + Website Launch Workflow (ข้อ 8.14–8.15, ADR 0033 + 0035):** Web 0 → Web 1 → Web 2 → Web 3 → Web 4 ตามตารางข้อ 8.15.10 เริ่มหลัง Founder ตัดสิน D9, D13, D14 และได้ C12–C14 (แนะนำต่อจาก Sprint 8)

**ภายหลัง:** ข้อมูลสาธารณะ (Pantip, คู่แข่ง, AI search/GEO) และการเสนอ Brand Profile เวอร์ชันใหม่จากหลักฐานที่สะสม

---

### Changelog

- **2026-12-05** — v1.43 ปริมาณค้นหาจาก Keyword Planner ที่ Founder export เอง (D17, ADR 0045; แก้ ADR 0035 และ 0044):
  - insight: ไฟล์ export + แถว (migration 0050–0051), ส่งผ่าน MCP `record_planner_export` / `list_planner_exports`, อนุมัติหรือปฏิเสธโดยคนใน Console (API 5 route), อนุมัติแล้วบันทึกหลักฐาน `keyword_planner`/`manual`
  - web: keyword universe, คะแนน opportunity และ dossier อ่านปริมาณจาก export ที่อนุมัติแล้ว; ไม่เปลี่ยนเกณฑ์หรือสูตร
  - `D13_RULES` และพรอมต์ `research_market_and_audience` ขั้น 3a บอกให้ขอไฟล์ export จาก Founder แทนการเดาตัวเลข
- **2026-12-04** — v1.42 Provisioning workspace ลูกค้า สมาชิก และงบ (ADR 0048; Founder ตัดสิน 2026-12-04 ให้ลูกค้า #2 เป็นต้นไปมี workspace ของตัวเอง และเชิญด้วยลิงก์ใช้ครั้งเดียวเพราะ Keycloak stage 0 ไม่มี SMTP):
  - **Platform operator** (`core.platform_operators`, ให้สิทธิ์ด้วย SQL เท่านั้น: `provision-founder.sql`) สร้าง workspace + งบ AI ต่อเดือน + ลิงก์เชิญคนแรก, ระงับ/เปิดใช้ และตั้งงบที่ Console `/admin`; API `/v1/platform/*` ไม่สนใจ role ใน tenant
  - **Role DB แยก `agency_provisioner`** (ไม่มี BYPASSRLS, grant ระดับคอลัมน์, เขียนได้เฉพาะ tenant ที่ transaction ประกาศ, อ่านคำเชิญข้าม tenant ได้แค่แถวที่ token hash ตรง) + pool แยก `DATABASE_PROVISIONER_URL` (migration 0049)
  - **ลิงก์เชิญใช้ครั้งเดียว** (72 ชั่วโมง, เก็บแค่ SHA-256, token อยู่ใน fragment `/invite#…` จึงไม่เข้า log): รับคำเชิญแล้ว API สร้างบัญชี Keycloak ผ่าน service account `agency-os-provisioner` (manage-users อย่างเดียว) นอก transaction พร้อมรหัสผ่านชั่วคราว + บังคับตั้งรหัสใหม่และแอปยืนยันตัวตน; คนที่มีบัญชีแล้วได้แค่ membership
  - **สมาชิก:** หน้า "สมาชิก" (Console) และ "ทีม" (Portal) — `member.read` (agency_owner, strategist, client_admin), `member.manage` (agency_owner ทุก role; client_admin เฉพาะ role ฝั่งลูกค้า), `budget.read`; ห้ามแก้สิทธิ์ตัวเอง; tenant ที่ถูกระงับปิดสำหรับสมาชิก
  - audit ทุกขั้นลง hash chain ของ tenant นั้นเอง; ไม่มีเครื่องมือ MCP สำหรับ provisioning
  - ต้องทำบน stage 0 หลัง deploy: รัน `provision-founder.sql` อีกครั้งเพื่อให้ founder เป็น operator และตรวจ TO VERIFY เรื่อง audience ของ Keycloak admin API (`infra/internal/README.md`)
  - ถัดไป: ย้าย JE Solar ออกจาก workspace ทดสอบไป workspace ของตัวเอง (ต้องถาม Founder เพราะเป็นการย้ายข้อมูล)
- **2026-12-04** — v1.41 Local Search engine v1 (ข้อ 8.6, Founder ตัดสินใจ 2026-12-04, ADR 0050; ระหว่างรอสิทธิ์ GBP API (C5) ใช้โหมดกรอกเองและ CSV):
  - `modules/local-search` + schema `local_search` (migration 0048): โปรไฟล์ธุรกิจ Google, คะแนนรีวิวรายวัน, รีวิวของแบรนด์เองที่นำเข้าจาก CSV (ลบข้อมูลส่วนบุคคลก่อนเก็บ ไม่เก็บชื่อผู้รีวิว กันนำเข้าซ้ำด้วย SHA-256 รีวิว 1–3 ดาวส่งต่อคนทันที), ร่างคำตอบรีวิวและคำขอรีวิวที่ต้องผ่าน approval (`local_search.review_reply`, `local_search.review_request`) แล้วคนโพสต์หรือส่งเอง, หน้าบริการตามพื้นที่ และ GEO fact check; ไม่เก็บรีวิวของคู่แข่ง (ADR 0035 แถว 8)
  - คำขอรีวิวตาม playbook: `service_booking` เมื่อการจองเสร็จจริง, `quote_project`/`b2b_sales` เมื่อดีลปิดได้ (ยังไม่มี event งานติดตั้งเสร็จ), แบบอื่นสร้างเอง; ระบบเปิดเป็นร่างผ่าน outbox → Temporal เท่านั้น, ถามแต่ละคนได้ไม่เกินครั้งละ 180 วัน, อ้างถึงผู้รับด้วยรหัสอ้างอิงเท่านั้น และข้อความห้ามมีของแลก ห้ามขอเฉพาะคนที่พอใจ
  - หน้าตามพื้นที่: จาก `serviceAreas` ใน Brand Profile ที่อนุมัติ + keyword งานวิจัยที่มีชื่อพื้นที่ ส่งเป็นไอเดียคอนเทนต์ (บทความเว็บ สถานะ idea) เฉพาะพื้นที่ที่มีคนค้นหา; GEO อ่าน baseline จากงานวิจัยแบรนด์และบันทึกการตรวจคำตอบ AI เทียบ profile พร้อมจุดที่ต้องแก้
  - readiness: `local_search.google_business_profile_manager` เปลี่ยนเป็นตรวจเองจากโปรไฟล์ที่บันทึก และเพิ่ม `local_search.location_verified` (ข้อ 8.13); สถานะที่เคยกรอกเองของรายการ manager จะไม่ถูกนับ
  - API `/local-search/*` + สิทธิ์ `local_search.read/write/approve`, MCP 7 tools (ร่างได้ ส่งขออนุมัติได้ แต่อนุมัติ/ทำเครื่องหมายว่าโพสต์แล้วไม่ได้) + prompt `reply_to_reviews`, Console แท็บ "Local / รีวิว", eval `review_reply` 52 เคส (สมมติทั้งหมด รันเองผ่าน `llm-evals.yml`)
  - เลขเวอร์ชันนี้ต่อจาก v1.39 ของ branch ฐาน ถ้า rebase หลัง PR อื่น merge ให้เลื่อนเลข
- **2026-12-04** — v1.40 Business-model playbooks: แพลตฟอร์มรองรับหลาย business model (Founder ตัดสินใจ 2026-12-04, ADR 0049; ลูกค้า #2 คือผู้ติดตั้งโซลาร์ที่ขายแบบสำรวจหน้างานแล้วเสนอราคา):
  - แบรนด์มี `business_model` (`service_booking`, `quote_project`, `b2b_sales`, `ecommerce`, `local_retail`, `lead_gen`) และ `claim_packs` (`health_wellness`, `financial_return`, `regulated_finance`) ตั้งในแท็บ "ตั้งค่าแบรนด์" ด้วยสิทธิ์ `brand.profile.approve` (audit ทุกครั้ง); แบรนด์เดิมไม่ backfill ค่าว่างใช้ playbook เดิมทุกอย่าง
  - playbook ในโค้ด (`@agency-os/onboarding/contract`): conversion ต่อกลุ่มลูกค้าและค่าเริ่มต้น, ลำดับ engine, คำ CTA, ช่องทาง และคำกล่าวอ้างต้องห้ามตั้งต้น; conversion เป็นชุดปิด `line_add, booking_request, quote_request, b2b_quote, phone_call, form_lead, purchase, awareness` ใช้กับ persona, research scope/launch brief, เป้าหมายคอนเทนต์, lesson และหน้า landing ของ tracking link
  - guard ตาม claim pack: ตรวจภาวะสุขภาพ (persona, finding, scope, dossier) เฉพาะ `health_wellness`; `financial_return` เพิ่มการตรวจคำว่า "คืนทุนแน่นอน", "ค่าไฟเป็นศูนย์", "การันตีผลตอบแทน" และตัวเลขความประหยัดที่ไม่บอกว่าเป็นค่าประมาณ; claims checker, ตัวตอบคำถาม, ตัวร่าง profile และ prompt ของ MCP อ่าน model และ pack ของแบรนด์แทนการผูกกับ sound healing; owned audience ใช้พื้นที่ให้บริการของแบรนด์แทนกรุงเทพ
  - migration 0046–0047 (ขยาย CHECK แบบ `NOT VALID` แล้ว validate, เพิ่มคอลัมน์หน้า landing ต่อ conversion), readiness ตาม playbook (ข้อ 8.13), eval เพิ่มเคสโซลาร์และร้านออนไลน์ (สมมติทั้งหมด)
- **2026-12-04** — v1.39 การวิจัยแบรนด์เป็นขั้นที่ทุกแบรนด์ต้องผ่านและทุก engine ใช้ร่วมกัน (Founder ตัดสินใจ 2026-12-04, ADR 0047; แก้ ADR 0035 และ 0044):
  - research program หนึ่งชุดต่อแบรนด์ (`collecting` → `submitted` → `approved`) ด่านเดียว `web.research.dossier_approved`, research scope แยกจาก Launch Brief, สร้างอัตโนมัติเมื่อบันทึกงานวิจัยครั้งแรก
  - launch รอที่ `research` จน research อนุมัติ แล้วเริ่ม strategy พร้อมบันทึกเวอร์ชัน dossier; ตัดด่าน `research_approved`/`personas_confirmed` ระดับ launch และสิทธิ์ `web.launch.approve_client`
  - migration 0032–0045 (expand; backfill 1:1; ยกเลิกคำขออนุมัติด่านเก่าที่ค้าง), API `/research/*`, MCP, Console แท็บ "วิจัยแบรนด์", onboarding engine `research` (ข้อ 8.13)
  - runbook: ห้ามบันทึกงานวิจัยระหว่างรัน migration กับ deploy แอปเวอร์ชันนี้; ลบคอลัมน์เก่า (`project_id` ของตารางวิจัย, ด่านของ launch) ใน contract migration ภายหลัง
- **2026-12-03** — v1.38 เสนอ Design Studio (ข้อ 8.14, ADR 0046 สถานะ Proposed; แก้ ADR 0033): art direction ก่อน token, คลังความรู้ดีไซน์ + กฎตัวอักษรไทย + รายการหน้าตาแบบ AI ที่ห้ามใช้, วงจรวิจารณ์ที่ให้คะแนนเทียบคู่แข่งก่อนคนเห็น, site-kit ที่ยืดหยุ่นขึ้น, ภาพจริงก่อนพร้อม shot list, บทเรียนดีไซน์ที่คนอนุมัติ และ pilot 3 แบบของลูกค้า #1 ก่อนเริ่ม Web 1
- **2026-12-03** — v1.37 Web 0 ส่วนที่เหลือ: launch project, งานวิจัย และ Research Dossier (ข้อ 8.15.10, ADR 0044; แก้ ADR 0035):
  - `modules/web` + schema `web` (migration 0031): state machine ของการเปิดตัวเว็บพร้อม property test, ด่าน `research_approved`/`personas_confirmed` ผ่าน approvals, brief ตาม D14 + baseline 28/90 วัน
  - keyword universe, ตาราง gap คู่แข่ง, content opportunity ที่จัดอันดับด้วยสูตรที่เขียนไว้, GEO baseline, การวัด PageSpeed/CrUX บน Temporal (คีย์เลือกได้ ไม่อยู่ใน URL) และ collector YouTube/Keyword Planner แบบปฏิเสธเสมอ
  - Research Dossier + ตรวจอัตโนมัติ 12 ข้อ; analytics เพิ่ม store อันดับคำค้น; insight เพิ่ม `evidenceSummary`/`knownEvidence`
  - สิทธิ์ `web.launch.read`/`manage`/`approve_client`; API 25 route; Console แท็บ "เปิดตัวเว็บ" + dossier พิมพ์ได้ + export; MCP 14 เครื่องมือ + 2 prompt; eval `launch_research` 44 เคส
- **2026-12-03** — v1.36 วิจัยกลุ่มลูกค้าและ persona (ข้อ 8.5.3, ส่วนแรกของ Web 0, ADR 0035; แก้ ADR 0033):
  - ADR 0035: ผลตรวจทุกแหล่ง TO VERIFY ในตารางข้อ 8.15.4 จากเอกสารทางการ (รายการที่ยังตรวจไม่ได้ระบุไว้ตรง ๆ), โมเดลหลักฐาน → ข้อค้นพบ → persona, วงจร persona และด่านคนยืนยัน, ตัวกันภาวะสุขภาพและข้อจำกัด
  - `modules/insight` + schema `insight` (migration 0028) และ `content.items.persona_id` (FK `NOT VALID` แล้ว validate ใน 0030, index แบบ concurrently ใน 0029); isolation suite ครอบคลุม schema ใหม่และสิทธิ์ 2 คอลัมน์ของ scheduler
  - ตรวจความสดของ persona ทุกวันจันทร์ 10:30 บน Temporal; read model ข้อมูลของแบรนด์ผ่าน public API ของ analytics/booking/pipeline; ลีดต่อ persona
  - สิทธิ์ `insight.read`/`insight.write`, ยืนยันด้วย `brand.profile.approve`; API 14 route; Console แท็บ "กลุ่มลูกค้า"; MCP 9 เครื่องมือ + prompt `research_audiences` และแนวทาง persona ในพรอมต์เขียนคอนเทนต์
- **2026-12-03** — v1.35 Content creator ระดับ 1 (ข้อ 8.5.2, ADR 0043; นโยบายตาม ADR 0041 §2, §5):
  - `content.item_embeddings` (migration 0027): vector ของชื่อ ฮุก และเนื้อหาชิ้นที่เผยแพร่แล้ว ลบข้อมูลส่วนบุคคลก่อนส่ง Voyage, FK ไปที่ชิ้นงาน (ลบตามชิ้นงาน), FORCE RLS, HNSW กรองตามแบรนด์; Temporal embed เมื่อ `content.published` แบบ idempotent ต่อชิ้นและเวอร์ชัน (sha256 ของข้อความ) + เติมย้อนหลังทุกคืน, ไม่มี key = fail closed
  - ตัวอย่างที่ได้ผล: 20 ชิ้นที่หัวข้อใกล้ที่สุด จัดอันดับด้วย 0.5·ความใกล้ + 0.4·ลีดถ่วงความสด (log) + 0.1·ตรง brief, ตัดชิ้นที่ fatigue หรือใช้เทรนด์ที่หมดกระแส (ยกเว้นขอ comeback), แสดงขนาดตัวอย่าง และบอก "ข้อมูลยังไม่พอ" เมื่อชิ้นที่วัดผลได้ < 10
  - Bandit (discounted Thompson sampling) ต่อรูปแบบและประเภทฮุก: ≥ 20% ของช่องเป็นการลองของใหม่, ไม่แนะนำสิ่งที่คนเริ่มเบื่อ, ไม่มีข้อมูล = สุ่มเท่ากันและติดป้ายลองของใหม่, seed ต่อแบรนด์ต่อสัปดาห์; property test ครบ
  - API 2 route (`growth.read`, ไม่มีสิทธิ์ใหม่), Console การ์ด "แนวทางสัปดาห์นี้" และ "ตัวอย่างที่ได้ผล", MCP `find_winning_examples` + `recommend_next_tests` และ prompt `content_creator`, `content_plan_week`, `write_post` เรียก playbook + คำแนะนำ + ตัวอย่างก่อนเขียน เรียนรู้โดยไม่ลอก และบอกว่าใช้อะไร
- **2026-12-03** — v1.34 Growth Content Loop (ข้อ 8.5.1, ADR 0040; นโยบายตาม ADR 0041):
  - `modules/growth` + schema `growth` (migration 0026) และ brief ใน `content.items` + `content.item_reviews`; FORCE RLS ทุกตาราง, ไม่มี DELETE, ชุดทดสอบ tenant isolation ครอบคลุมตารางใหม่
  - Trend radar: สัญญาณพร้อมแหล่งอ้างอิง, คำค้น Search Console ที่กำลังขึ้นรายวัน (Temporal, idempotent), momentum และสถานะ ขึ้น → พีค → ขาลง → หมดกระแส พร้อมประวัติ
  - ลิงก์ UTM ต่อชิ้น (https, ไม่ redirect, `ct-<12 hex>`) และ lead อัตโนมัติจาก GA4 + Meta แยกจากตัวเลขที่คนกรอก
  - Playbook: บทเรียนที่เซิร์ฟเวอร์ตรวจกับข้อมูลและคนอนุมัติผ่าน `growth.lesson`, ตรวจซ้ำรายสัปดาห์ → `stale` + คำขอปลด, half-life 6 สัปดาห์, fatigue, scorecard และ A/B ในช่วงเวลาเดียวกัน
  - สิทธิ์ `growth.read`/`growth.write`; API 11 route; problem document มี `details.reason` สำหรับ error ฝั่ง client; Console แท็บ "เติบโต"; MCP 6 เครื่องมือ (คำอธิบายอ้างเกณฑ์จากค่าคงที่ของเซิร์ฟเวอร์) + prompt `trend_research`, `content_creator`, `review_growth` และปรับ `content_plan_week`, `write_post`
- **2026-12-03** — v1.33 Media Engine L1 แบบ proposals only (ข้อ 8.8, W10–W11, D7 ระดับ L1, ADR 0042):
  - schema `media` (migration 0025): guardrails + kill switch ต่อแบรนด์, เพดานงบต่อสกุลเงิน, ข้อเสนอปรับงบพร้อม snapshot ตัวเลขที่อ้าง และรายการแคมเปญที่ปรับ; FORCE RLS และ constraint ทุก invariant
  - ผลลัพธ์แคมเปญ 7/28 วันจาก Meta Ads ใน analytics ด้วยจำนวนเต็มและปัดครั้งเดียว; ข้อเสนอถูกปฏิเสธเมื่อผิด guardrail หรือ kill switch หยุดอยู่ (property test); อนุมัติผ่าน approvals (`media.budget_proposal`, module-decided) และ outbox ส่งแค่ id
  - สิทธิ์ใหม่ `media.read`, `media.write`, `media.approve`, `media.kill`; API 14 route, Console แท็บ "โฆษณา", kill switch บนหน้าแรกของ Client Portal สำหรับผู้มี `media.kill`, MCP 4 เครื่องมือ + prompt `propose_budget_changes` (อนุมัติ บันทึกว่าปรับแล้ว ตั้ง guardrails และ kill switch ไม่อยู่ใน MCP)
  - ระบบไม่เขียนเข้าแพลตฟอร์มโฆษณา: คนปรับงบและหยุดแคมเปญใน Ads Manager เอง; ยังเหลือสิทธิ์เขียน Meta (D7), Google Ads, อ่านงบอัตโนมัติ และ Sentinel
- **2026-12-02** — v1.32 เพิ่มข้อ 8.5.3 วิจัยกลุ่มลูกค้าและคอนเทนต์ตามกลุ่ม (persona ที่มีหลักฐานและคนยืนยัน, วัด lead ต่อกลุ่ม, ห้ามแบ่งกลุ่มตามภาวะสุขภาพ; สร้างร่วมกับ Web 0 หลังเขียน ADR 0035)
- **2026-12-02** — v1.31 Tenant isolation suite ครอบคลุม schema `analytics` และ `vault` แล้ว และปิดช่องโหว่ที่เทสต์เจอ:
  - เทสต์ใหม่: agency_app อ่าน/เพิ่ม/แก้/ลบแถวของ tenant อื่นไม่ได้ (รวม WITH CHECK) ทุกตาราง analytics + vault; ตารางสิทธิ์ของ `agency_agent_reader`, relay (scheduler + reminder scan) และ agency_app ถูกล็อกจาก catalog; มีแค่ agency_app ที่เข้าถึง `vault.credentials` ได้ (ADR 0028 §4); guard ใน catalog ว่าทุกตารางที่มี `tenant_id` ในทุก schema ต้อง ENABLE + FORCE RLS และทุก view ต้องเป็น `security_invoker`
  - ช่องโหว่: SQL ที่ agent เขียนเรียก `set_config('app.tenant_id', …)` ใน SELECT เดียวแล้วอ่านข้อมูล tenant อื่นได้ แก้ด้วย migration 0024 (sealed agent scope ผูกกับ transaction id, `analytics.enter_agent_scope`) และ `runAgentQuery` เรียกก่อน READ ONLY; ADR 0028 §5 เพิ่ม amendment
- **2026-12-02** — v1.30 Feedback Loop วงจรแรก (ข้อ 8.12, Sprint 7 ข้อ 7, ADR 0038):
  - schema `feedback` (migration 0023): คำถามที่ตอบไม่ได้ (ไม่ระบุตัวตนก่อนเก็บด้วย redaction ของ Brand Brain), เรื่องที่เอกสารขาด, เอกสารที่ร่างพร้อมคำถามอ้างอิง; FORCE RLS และ constraint ทุก invariant (อนุมัติแล้วต้องมีการตัดสินของคนและเอกสารใน Brand Brain)
  - จัดกลุ่มรายสัปดาห์แบบ deterministic (normalise ภาษาไทย ตัดคำลงท้าย/คำถาม + Jaccard ของคำและ trigram, property test); แชตหรือคนตั้งชื่อและรวมกลุ่ม
  - อนุมัติผ่าน approvals (`feedback.gap_document`, ตัดสินได้ที่หน้าเอกสารเท่านั้น) และเพิ่มเอกสารเข้า Brand Brain ใน transaction เดียวกันผ่าน `createScopedBrandBrainUnitOfWork` ที่ผูกใน composition root ของ API — ล้มขั้นใดขั้นหนึ่ง ย้อนทั้งหมด
  - สิทธิ์ใหม่ `feedback.read`, `feedback.write`, `feedback.approve`; API 17 route, Console แท็บ "ช่องว่างความรู้", MCP 5 เครื่องมือ + 2 prompt และ prompt/เครื่องมือ Brand Brain เดิมสั่งให้บันทึกคำถามเมื่อหาคำตอบไม่เจอ
- **2026-12-02** — v1.29 บันทึกข้อตกลงกับ Founder เรื่อง content creator ที่เก่งขึ้นเรื่อยๆ (ข้อ 8.5.2, ADR 0041): ไม่ fine-tune Claude ให้ระบบรอบตัวเป็นตัวเรียนรู้; ระดับ 1 retrieval โพสต์ที่ชนะ + playbook + bandit; ระดับ 2 โมเดลทำนาย lead ใน ML service เปิดเมื่อข้อมูล ≥ 150 โพสต์ใน 8 สัปดาห์และชนะ baseline; ระดับ 3 scorecard + golden set; ความสดของความรู้ (half-life 6 สัปดาห์, บทเรียน stale, สถานะเทรนด์, fatigue)
- **2026-12-02** — v1.28 Client Portal v1 (W12, ADR 0039) เสร็จก่อนกำหนด:
  - อยู่ใน `apps/console` ที่ `/portal/t/{tenant}/brands/{brand}` (ไม่แยก `apps/portal`) ใช้ BFF, Keycloak client, session ใน Valkey และ CSP เดิม; ลูกค้าเข้าพอร์ทัลทันทีหลัง login, คอนโซลส่ง role ฝั่งลูกค้ากลับไปที่พอร์ทัล และทีมเอเจนซี่ดูตัวอย่างได้ด้วยสิทธิ์ของตัวเอง
  - หน้า: ภาพรวม (ตัวเลขสำคัญเทียบสัปดาห์ก่อน, งานรออนุมัติ, การจอง 7 วันข้างหน้า, ความผิดปกติ, มูลค่าไปป์ไลน์และที่ปิดได้ปีนี้), รออนุมัติ (คอนเทนต์ผ่าน `content.approve`, ข้อความติดต่อและใบเสนอราคาผ่าน `pipeline.approve` ไม่ใช้ route อนุมัติทั่วไป; ขอให้แก้ไขต้องมีความเห็น), การจอง (ไม่มีข้อมูลส่วนบุคคล; ผู้ดูแลฝั่งลูกค้ายืนยัน/ยกเลิกได้) และรายงาน (CSV สร้างใน BFF: UTF-8 + BOM, กัน formula injection)
  - ไม่เปลี่ยนสิทธิ์; `GET /v1/me` ส่ง `permissions` ต่อ membership และเทสต์ "client portal capabilities" ล็อกสิทธิ์ที่พอร์ทัลใช้; Playwright เพิ่มเส้นทางของผู้อนุมัติฝั่งลูกค้า (ผู้ใช้ `e2e-client` ใน realm สำหรับ dev)
- **2026-12-02** — v1.27 Founder อนุมัติ D9 (ADR 0033 Web Engine และลำดับงาน), D13 (แหล่งข้อมูลวิจัยและกติกาการเก็บตามตารางข้อ 8.15.4) และ D14 (เป้าหมายเว็บลูกค้า #1: B2C เพิ่มเพื่อน LINE + ขอจอง, B2B ขอใบเสนอราคา, วัดที่ 30/90 วัน) ตามค่าที่แนะนำ; ADR 0033 เปลี่ยนเป็น Accepted; Web 0 เริ่มได้เมื่อ ADR 0035 เขียนเสร็จ
- **2026-12-02** — v1.26 Content Engine v1 (ข้อ 8.5, ADR 0037) เสร็จก่อนกำหนด W8–W9:
  - schema `content` (migration 0022): ชิ้นงาน วงจรสถานะ (state machine + property test) และผลลัพธ์ต่อชิ้น; FORCE RLS และ constraint ทุก invariant (งานที่อนุมัติ/ตั้งเวลา/เผยแพร่ต้องมีการอนุมัติของคน)
  - ตรวจคำต้องห้ามแบบ deterministic จากโปรไฟล์ที่อนุมัติ (ไทย/อังกฤษ) ก่อนส่งตรวจ และอนุมัติผ่าน approvals ใน transaction เดียวกันด้วยกลไกเดียวกับ pipeline (`createScopedApprovalsUnitOfWork` + `moduleDecidedKinds`, `request` รับ id ที่ module เลือกเองได้) โดย `content.review` ตัดสินได้ที่หน้าคอนเทนต์เท่านั้น
  - สิทธิ์ใหม่ `content.read`, `content.write`, `content.approve`; API 17 route, Console แท็บ "คอนเทนต์", MCP 8 เครื่องมือ + 2 prompt
  - ยังไม่โพสต์ขึ้นแพลตฟอร์มอัตโนมัติ และยังไม่ตัดต่อ footage
- **2026-12-02** — v1.25 B2B Pipeline Engine v1 (ข้อ 8.7, ADR 0036) เสร็จก่อนกำหนด W10–W11:
  - schema `pipeline` (migration 0021): ICP, องค์กร, ผู้ติดต่อ (แหล่งที่มา + เลิกรับถาวร), ดีล (state machine + trigger), ข้อความติดต่อ และใบเสนอราคา (ยอดรวมจำนวนเต็ม VAT 7%)
  - ขออนุมัติผ่าน approvals module ใน transaction เดียวกัน (`createScopedApprovalsUnitOfWork`) และ route อนุมัติทั่วไปปฏิเสธรายการของ pipeline (`moduleDecidedKinds`) ให้ตัดสินด้วยสิทธิ์ `pipeline.approve` เท่านั้น
  - API 28 route, Console แท็บ "ไปป์ไลน์ B2B", MCP 12 เครื่องมือ + 3 prompt; ระบบไม่ส่งข้อความหรือข้อเสนอเอง
- **2026-12-02** — v1.24 Reporting Engine v1 (W5, ADR 0034): สรุปรายสัปดาห์แบบ deterministic และตรวจความผิดปกติทุกเช้า (median + MAD ของวันเดียวกัน 8 สัปดาห์, migration 0020 `analytics.anomalies`), แท็บ "รายงาน" ใน Console, MCP `get_weekly_summary`, `list_anomalies` และ prompt `weekly_report` (ADR เดิม 0033 เปลี่ยนเป็น 0034 เพราะ 0033 เป็น Web Engine แล้ว และ ADR วิจัยของ Website Launch Workflow ที่วางแผนไว้เลื่อนเป็น 0035)
- **2026-12-02** — v1.23 เพิ่มข้อ 8.15 Website Launch Workflow: 8 ขั้น (intake → research → strategy → design → content → build/QA → launch → hypercare) พร้อมด่านอนุมัติใน state machine ของระบบ, ตารางแหล่งข้อมูลวิจัยและเงื่อนไขของแต่ละแหล่ง, Research Dossier ที่ทุก finding ต้องมีหลักฐาน, Site Strategy, Launch Readiness Report และลำดับสร้าง Web 0–4 สำหรับ agent ที่รับช่วงไปทำ; เพิ่ม D13–D16, C12–C14, R13 และปรับแผนงานในข้อ 8.14
- **2026-12-02** — v1.22 เสนอ Web Engine (ข้อ 8.14, ADR 0033 สถานะ Proposed): ดีไซน์หลายแบบให้ลูกค้าเลือกผ่านหน้าเปรียบเทียบ, workspace + repo แยกต่อเว็บ, Agency OS เป็นต้นทางคอนเทนต์ และ deploy ได้ทั้ง server ของเราและของลูกค้า; เพิ่ม D9–D12, R12, ข้อ 9.5 และโครงสร้าง repo/data model
- **2026-12-02** — v1.21 Booking Engine v1 (ข้อ 8.4, ADR 0032) เสร็จก่อนกำหนด W6–W7:
  - schema `booking` (migration 0019): การจองซ้อนเป็นไปไม่ได้ในระดับ DB (exclusion constraint + btree_gist) และ property-based test ทั้งตัวคำนวณเวลาว่างและคำขอที่แย่งกัน
  - ข้อมูลลูกค้าเข้ารหัสใน API, อ่านได้เฉพาะสิทธิ์ใหม่ `booking.customer.read` และทุกการอ่านเข้า audit; สิทธิ์ใหม่ `booking.read`, `booking.write`, `booking.manage`
  - เตือนนัด 24 ชม./2 ชม. เป็น event `booking.reminder_due` จาก Temporal schedule ทุก 5 นาที (ส่ง LINE ภายหลัง)
  - API 28 route, Console แท็บ "การจอง", MCP 4 เครื่องมือ (สร้างได้แค่คำขอจอง คนยืนยัน)
  - stage 0: `generate-env.sh` สร้าง key ข้อมูลลูกค้าเองตอน deploy (ยังไม่ได้ deploy)
- **2026-12-02** — v1.20 Onboarding ระยะที่ 1 (Sprint 7 ข้อ 8, ADR 0031):
  - ทะเบียนข้อมูลที่ต้องใช้เป็นโค้ดใน `modules/onboarding` และตาราง `onboarding.requirement_statuses` เก็บเฉพาะสถานะที่คนบันทึก (migration 0018, FORCE RLS, audit ใน transaction เดียวกัน)
  - คะแนน = floor(Σ น้ำหนัก × เครดิต / Σ น้ำหนัก): จำเป็น 5, สำคัญ 3, มีก็ดี 1; ตรวจแล้ว 100%, ได้รับแล้ว 80%; engine พร้อมเมื่อรายการจำเป็นครบ
  - Console แท็บ "ความพร้อมของข้อมูล" และ MCP: `get_data_readiness`, `add_brand_document`, `set_requirement_status`, prompt `onboard_brand`
- **2026-12-02** — v1.19 Founder ตัดสินให้ Claude chat (ผ่าน MCP connector) เป็นตัวคิดหลักของระบบ ระบบมีหน้าที่เตรียมข้อมูล (ADR 0030):
  - ระบบไม่ต้องใช้ `ANTHROPIC_API_KEY`: worker เปิดได้โดยไม่มี key แม้ใน production โค้ด agent ฝั่ง server ยังอยู่เป็นทางสำรองสำหรับงานอัตโนมัติ
  - LLM evals ออกจาก CI gate ไปเป็น workflow `llm-evals` ที่สั่งรันเอง ให้รันก่อนเปิด agent ฝั่ง server และหลังแก้ prompt, dataset หรือ runtime
  - MCP ระยะที่ 2: เครื่องมือ Brand Brain 6 ตัว + prompt `draft_brand_profile` (ใช้กฎร่างชุดเดียวกับที่ผ่าน golden eval) + API อ่านข้อความเอกสารทีละช่วงพร้อม audit
  - บัญชี Claude ที่เชื่อม connector ต้องเป็นแพ็กเกจหรือการตั้งค่าที่ไม่นำแชตไปเทรนโมเดล (R11)
- **2026-12-02** — v1.18 Meta Ads connector (Sprint 7 ข้อ 2 ครบ 3 ตัว):
  - ตาราง `analytics.meta_ads_daily` + view `analytics_read.meta_ads_daily` (migration 0017)
  - ดึง insights ระดับแคมเปญรายวันผ่าน Graph API v23.0 และดึงซ้ำ 28 วันล่าสุดทุกครั้งตาม attribution window ของ Meta
  - Console มีฟอร์ม "เชื่อม Meta Ads" (เลขบัญชีโฆษณา + token ของ System User) API เข้ารหัส token ลง vault ใน transaction เดียวกันและไม่ส่ง token กลับ
  - stage 0 สร้าง key ของ vault บนเซิร์ฟเวอร์เองตอน deploy (API ได้แค่ public key, worker ได้ private key)
  - MCP: จำกัดจำนวนคำขอต่อ IP (120/นาที) ก่อนตรวจ token และ `pnpm verify` ตรวจ API types ของ Console เหมือน CI
- **2026-12-02** — v1.17 สร้าง service account ของเอเจนซี่ `agency-os-sync` ใน Google Cloud project `agency-os-516418`:
  - ไม่มีสิทธิ์ใดๆ ใน project เปิดใช้เฉพาะ Search Console API กับ Analytics Data API
  - สร้าง key pair บนเซิร์ฟเวอร์ stage 0 แล้วอัปโหลดเฉพาะ public certificate ขึ้น Google key หมดอายุ 2027-12-01
  - worker อ่าน key จากไฟล์ที่ mount ผ่าน Compose secret (`GOOGLE_SERVICE_ACCOUNT_KEY_FILE`)
  - เพิ่ม runbook การเพิกถอน credential
  - ยังต้องให้ลูกค้าเพิ่มอีเมล service account ใน Search Console/GA4 และรอสั่ง deploy
  - local dev ใช้ service account แยก `agency-os-sync-dev`
  - ทดสอบกับ je.co.th (เว็บของ founder): ยืนยัน Search Console แบบ Domain ผ่าน DNS แล้ว ติดตั้ง GA4 (`G-8X3BMCTK50`, property 566538971) โดยโหลดหลังผู้เข้าชมกดยอมรับคุกกี้ (PDPA)
  - แก้ปัญหาข้อมูลย้อนหลังหาย: ถ้า property เพิ่งยืนยัน Google จะยังไม่มีข้อมูล ระบบเดิมบันทึกช่วงนั้นว่าว่างถาวร ตอนนี้ระบบจะเช็กซ้ำและเริ่มดึงย้อนหลังใหม่เองเมื่อ Google มีข้อมูล (migration 0016, ADR 0028 amendment)
- **2026-12-02** — v1.16 เริ่ม Data Foundation (Sprint 7 ข้อ 1–4): ADR 0028; schema `analytics` + `analytics_read`; vault เข้ารหัสแบบ envelope (API เขียนได้อย่างเดียว worker ถอดรหัส); connector Search Console ผ่าน service account ของเอเจนซี่; Temporal sync รายชั่วโมงพร้อม backfill 16 เดือน; ทางอ่านของ agent (role อ่านอย่างเดียว + timeout + จำกัดแถว) ต่อด้วยหน้าจอ "ข้อมูลการตลาด" ใน Console (เชื่อม Search Console, หยุด/ดึงต่อ, ดูสถานะ) พร้อม API `analytics.read`/`analytics.manage` และ audit; ตามด้วย GA4 (Data API runReport: ช่องทาง/แหล่ง/แคมเปญ/หน้าแรก/อุปกรณ์, key events, รายได้เป็นหน่วยย่อย) และ view `marketing_daily` ที่รวม Search Console กับ GA4 ต่อแบรนด์ต่อวัน; ยังเหลือ Meta และ eval
- **2026-12-01** — v1.15 Founder ตัดสินสร้าง Ops Console ก่อน MCP connector เพื่อให้ใช้ระบบผ่านหน้าเว็บได้: เพิ่ม Sprint 7 ข้อ 0 และ ADR 0027 (Next.js BFF); stage 0 ขึ้นระบบที่ login.agency.how.co.th และ api.agency.how.co.th แล้ว
- **2026-12-01** — v1.14 Founder ตัดสินใช้ DigitalOcean ทั้งระบบเป็นระยะที่ 1 และติดตั้ง Keycloak เองแทน WorkOS (ADR 0026 แทน ADR 0008–0010, 0012–0014 และส่วน hosting ของ 0004, 0007; AWS เป็นทางย้ายในอนาคต); ปรับ A4–A17, C1–C2, นโยบาย credential ข้อ 8.10 และเพิ่ม Sprint 7 ข้อ 9 (platform ระยะที่ 1)
- **2026-12-01** — v1.13 จากการค้นแนวคิด marketing automation: เพิ่มการส่ง conversion จริงกลับแพลตฟอร์มโฆษณา (8.10), LINE lifecycle (8.3), Sentinel (8.8), event จาก Booking (8.4), ระบบรีวิวที่เริ่มจากการจองจริงและ GEO fact-check (8.6), holdout test และเงื่อนไขการทำ MMM (8.9); ไม่เพิ่ม creative testing เป็นงานแยก
- **2026-12-01** — v1.12 เพิ่มข้อ 8.13 Client Onboarding & Data Readiness (สแกนข้อมูลสาธารณะ, ทะเบียนข้อมูลที่ต้องใช้, readiness report, ถามเฉพาะสิ่งที่ขาด, ชุดตั้งต้นวันแรก, readiness score) และจัดลง Sprint 7–8
- **2026-12-01** — v1.11 เพิ่มข้อ 8.12 Feedback Loop (เสียงของตลาด → insight → คนตัดสินใจ → คอนเทนต์ → วัดผล → Learning log) และจัดลง Sprint 7–9
- **2026-12-01** — v1.10 เพิ่มข้อ 8.11 สั่งงานผ่าน Claude chat (MCP connector): อ่านอย่างเดียวใน Sprint 7, เครื่องมือเขียนผ่าน approval ใน Sprint 8
- **2026-12-01** — v1.9 เพิ่มข้อ 8.10 Data Foundation และเครื่องมือของ agent (จากการทบทวนแนวทาง Marketing Engineering): อ่านจาก warehouse เขียนผ่าน API, นโยบาย credential ของแพลตฟอร์มโฆษณา, creative registry, pain-point mining และสิ่งที่ไม่รับมาใช้; ปรับข้อ 8.2, 8.6, 8.8 และวางแผน Sprint 7
- **2026-12-01** — v1.8 Sprint 6 เสร็จ: AI ร่าง Brand Profile เป็นงานเบื้องหลังบน Temporal ผ่าน API, ตัดข้อมูลส่วนตัวออกจาก testimonial ก่อนนำเข้า, golden eval ของตัวร่าง profile 50 เคส (ผ่าน 100%); เพิ่มข้อ 17 และ backlog Sprint 7
- **2026-12-01** — v1.7 Sprint 5 เสร็จ: Brand Brain HTTP API + สิทธิ์ + เทสต์ทุก role × endpoint, ลบเอกสารตาม PDPA, golden eval ของ agent ตอบลูกค้า (ผ่าน 100%), Claims Checker อธิบายเป็นภาษาไทย, แก้ gateway ไม่บันทึกค่าใช้จ่ายเมื่อ output ไม่ตรง schema; เพิ่มข้อ 16 และ backlog Sprint 6
- **2026-12-01** — v1.6 demo end-to-end (`pnpm demo`), agent ร่าง profile และตอบลูกค้า, embedder offline สำหรับ dev, ตัวตรวจข้อความวนซ้ำใน agent-runtime; ผลรันกับ Claude จริงครั้งแรกอยู่ในข้อ 15
- **2026-12-01** — v1.5 Sprint 4 เสร็จ: Brand Brain foundation (schema + RLS, ingest/chunk ภาษาไทย, Voyage embeddings, filtered HNSW search, versioned BrandProfile), Voice & Claims Checker, eval harness + golden set 60 เคส + CI gate, data catalog; เพิ่มข้อ 15 และ backlog Sprint 5
- **2026-12-01** — v1.4 Sprint 3 เสร็จ: agent-runtime (routing, budget guard, cost จาก usage จริง, injection defence, refusal fallback) และ apps/worker (Temporal approval gate + outbox relay); เพิ่มข้อ 14 และ backlog Sprint 4
- **2026-12-01** — v1.3 Sprint 2 เสร็จ: outbox, cost ledger + budget guard, approvals + API, Valkey rate limit, container image, contract/mutation/SAST gates; เพิ่มข้อ 13 และ backlog Sprint 3
- **2026-12-01** — v1.2 Sprint 1 เสร็จ: ฐานระบบ (kernel, config, observability, db + RLS, audit, API, Terraform, CI) ผ่านทุก gate; เพิ่ม R11 (PDPA cross-border) และ backlog Sprint 2
- **2026-12-01** — v1.1 อัปเดตตามคำตอบ D1, D3, D4 และ D5: ลูกค้ารายแรกเป็นธุรกิจ Sound Healing (B2B + B2C), เปลี่ยน playbook แรกเป็นธุรกิจบริการ, ยกระดับ tech stack เป็น enterprise (AWS, Aurora PostgreSQL, Temporal, Fastify, Kysely, Terraform), เพิ่ม Booking, Local Search และ B2B Pipeline Engine, เพิ่ม pen test และ DR drill และเชื่อมกับ ENGINEERING_STANDARDS.md
- **2026-11-30** — v1.0 แผนปฏิบัติการฉบับแรก
