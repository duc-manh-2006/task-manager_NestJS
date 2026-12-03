import {
  Body, Controller, Delete, Get, Param, ParseIntPipe,
  Patch, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { TasksService } from './tasks.service';
import { CreateTaskDto, FilterTaskDto, UpdateTaskDto } from './dto/task.dto';

type AuthRequest = { user: { sub: number; email: string } };

@UseGuards(AuthGuard)
@Controller('tasks')
export class TasksController {
  constructor(private tasks: TasksService) {}

  @Post()
  create(@Req() req: AuthRequest, @Body() dto: CreateTaskDto) {
    return this.tasks.create(req.user.sub, dto);
  }

  @Get()
  findAll(@Req() req: AuthRequest, @Query() q: FilterTaskDto) {
    return this.tasks.findAll(req.user.sub, q);
  }

  @Get(':id')
  findOne(@Req() req: AuthRequest, @Param('id', ParseIntPipe) id: number) {
    return this.tasks.findOne(req.user.sub, id);
  }

  @Patch(':id')
  update(
    @Req() req: AuthRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateTaskDto,
  ) {
    return this.tasks.update(req.user.sub, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: AuthRequest, @Param('id', ParseIntPipe) id: number) {
    return this.tasks.remove(req.user.sub, id);
  }

  @Post(':id/restore')
  restore(@Req() req: AuthRequest, @Param('id', ParseIntPipe) id: number) {
    return this.tasks.restore(req.user.sub, id);
  }
}
