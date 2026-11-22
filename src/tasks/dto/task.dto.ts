import {
  IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength,
} from 'class-validator';

const STATUSES = ['TODO', 'DOING', 'DONE'];
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'];
const DATE_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MSG = 'Ngày phải có dạng YYYY-MM-DD';

export class CreateTaskDto {
  @IsNotEmpty()
  @MaxLength(100)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsIn(STATUSES)
  status?: 'TODO' | 'DOING' | 'DONE';

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: 'LOW' | 'MEDIUM' | 'HIGH';

  @IsOptional()
  @Matches(DATE_FORMAT, { message: DATE_MSG })
  dueDate?: string;
}

export class UpdateTaskDto {
  @IsOptional()
  @IsNotEmpty()
  @MaxLength(100)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsIn(STATUSES)
  status?: 'TODO' | 'DOING' | 'DONE';

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: 'LOW' | 'MEDIUM' | 'HIGH';

  @IsOptional()
  @Matches(DATE_FORMAT, { message: DATE_MSG })
  dueDate?: string;
}

export class FilterTaskDto {
  @IsOptional()
  @IsIn(STATUSES)
  status?: 'TODO' | 'DOING' | 'DONE';

  @IsOptional()
  @Matches(DATE_FORMAT, { message: DATE_MSG })
  dueAfter?: string;

  @IsOptional()
  @Matches(DATE_FORMAT, { message: DATE_MSG })
  dueBefore?: string;
}