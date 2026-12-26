import 'dotenv/config'
import { CreateBucketCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3'

const e = process.env
if (e.STORAGE_DRIVER !== 'local') {
  const s3 = new S3Client({ endpoint: e.S3_ENDPOINT, region: e.S3_REGION, forcePathStyle: true, credentials: { accessKeyId: e.S3_ACCESS_KEY!, secretAccessKey: e.S3_SECRET_KEY! } })
  await s3.send(new HeadBucketCommand({ Bucket: e.S3_BUCKET })).catch(() => s3.send(new CreateBucketCommand({ Bucket: e.S3_BUCKET })))
}
