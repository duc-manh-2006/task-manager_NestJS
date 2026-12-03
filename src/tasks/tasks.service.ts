import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, MoreThanOrEqual, Repository } from 'typeorm';
import { Task } from './task.entity';
import { CreateTaskDto, FilterTaskDto, UpdateTaskDto } from './dto/task.dto';

@Injectable()
export class TasksService {
  constructor(@InjectRepository(Task) private repo: Repository<Task>) {}

  create(userId: number, dto: CreateTaskDto) {
    const task = this.repo.create({ ...dto, user: { id: userId } });
    return this.repo.save(task);
  }

  findAll(userId: number, q: FilterTaskDto) {
    const qb = this.repo
      .createQueryBuilder('t')
      .where('t.userId = :userId', { userId });

    if (q.status) qb.andWhere('t.status = :status', { status: q.status });
    if (q.dueAfter) qb.andWhere('t.dueDate >= :after', { after: q.dueAfter });
    if (q.dueBefore) qb.andWhere('t.dueDate <= :before', { before: q.dueBefore });

    return qb.orderBy('t.dueDate', 'ASC').getMany();
  }

  async findOne(userId: number, id: number) {
    const task = await this.repo.findOne({
      where: { id, user: { id: userId } },
    });
    if (!task) throw new NotFoundException('Không tìm thấy công việc');
    return task;
  }

  async update(userId: number, id: number, dto: UpdateTaskDto) {
    const task = await this.findOne(userId, id);
    Object.assign(task, dto);
    return this.repo.save(task);
  }

  async remove(userId: number, id: number) {
    await this.repo.delete({ deletedAt: LessThan(new Date(Date.now() - 30_000)) });
    const result = await this.repo.softDelete({ id, user: { id: userId }, deletedAt: IsNull() });
    if (!result.affected) throw new NotFoundException('Không tìm thấy công việc');
    return { message: 'Đã xóa' };
  }

  async restore(userId: number, id: number) {
    const result = await this.repo.restore({
      id, user: { id: userId }, deletedAt: MoreThanOrEqual(new Date(Date.now() - 30_000)),
    });
    if (!result.affected) throw new NotFoundException('Không thể hoàn tác công việc này nữa');
    return { message: 'Đã khôi phục công việc' };
  }
}
