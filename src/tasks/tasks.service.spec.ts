import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { TasksService } from './tasks.service';
import { Task } from './task.entity';

describe('TasksService', () => {
  let service: TasksService;
  const repo = { findOne: jest.fn(), remove: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    const mod = await Test.createTestingModule({
      providers: [
        TasksService,
        { provide: getRepositoryToken(Task), useValue: repo },
      ],
    }).compile();
    service = mod.get(TasksService);
  });

  it('báo 404 khi task không thuộc user hoặc không tồn tại', async () => {
    repo.findOne.mockResolvedValue(null);
    await expect(service.findOne(1, 99)).rejects.toThrow(NotFoundException);
  });

  it('tìm task luôn kèm điều kiện userId', async () => {
    repo.findOne.mockResolvedValue({ id: 5 });
    await service.findOne(7, 5);
    expect(repo.findOne).toHaveBeenCalledWith({
      where: { id: 5, user: { id: 7 } },
    });
  });
});