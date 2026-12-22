# MRMI Patient Tracking

Webapp สำหรับ iPad ใช้ติดตามผู้ป่วยในการซ้อม MRMI แบบ realtime

**จุดที่ติดตาม:** Triage → ER / OR / ICU / Ward / Forensic / D/C

## ใช้งาน
1. เปิดลิงก์บน iPad แล้วกด Share → Add to Home Screen จะได้ไอคอนแบบแอป เปิดแล้วเต็มจอ
2. ใส่ PIN ของ drill ทุกเครื่องต้องใช้ PIN เดียวกัน (แนะนำ 6 หลักขึ้นไป)
3. กด **＋ ลงทะเบียน** แล้วกรอก No., เพศ, อายุ, Triage ส่วนเวลาจะใส่เป็นเวลาปัจจุบันให้อัตโนมัติ และแก้ได้
4. แตะการ์ดคนไข้เพื่อย้ายจุด เติม Dx และ Disposition, re-triage หรือแก้เวลาใน timeline
5. กด Export เพื่อดึง CSV ไปทำ AAR หรือวิเคราะห์ เช่น door-to-OR time

เมื่อเน็ตหลุด แอปยังใช้งานต่อได้ ข้อมูลจะ sync เองเมื่อเน็ตกลับมา

## รันในเครื่อง (โหมด DEMO)
ถ้ายังไม่ได้ใส่ config ใน `public/firebase-config.js` แอปจะเก็บข้อมูลไว้ในเครื่องเท่านั้น
```bash
cd public && python3 -m http.server 8080
```

## ตั้งค่า Firebase
1. ไปที่ Firebase Console แล้วสร้าง project
2. เปิด **Authentication → Sign-in method → Anonymous**
3. เปิด **Firestore Database** โดยเลือก production mode และ region `asia-southeast1`
4. ไปที่ Project settings → Add Web app แล้วคัดลอก config มาใส่ใน `public/firebase-config.js`
5. Deploy:
```bash
npm i -g firebase-tools
firebase login
firebase use --add
firebase deploy
```

## ข้อมูล
- Path: `events/{PIN}/patients/{No}`
- Fields: `no, sex, age, triage(1-4), loc, locAt, dx, dispo, moves[{from,to,at}]`
- ไม่เก็บชื่อหรือ HN ใช้แค่ No. ตามการ์ด
