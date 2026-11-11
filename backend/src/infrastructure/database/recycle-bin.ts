import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export function rethrowRecycleBinDeleteError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
    throw new ConflictException('Bản ghi đã có dữ liệu liên quan hoặc lịch sử nghiệp vụ. Chỉ được giữ trong thùng rác hoặc phục hồi.');
  }
  throw error;
}
