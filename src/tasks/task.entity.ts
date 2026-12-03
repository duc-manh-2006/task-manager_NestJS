import { Column, DeleteDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { User } from '../users/user.entity';

@Entity()
export class Task {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  title: string;

  @Column({ nullable: true })
  description: string;

  @Column({ default: 'TODO' })
  status: 'TODO' | 'DOING' | 'DONE';

  @Column({ default: 'MEDIUM' })
  priority: 'LOW' | 'MEDIUM' | 'HIGH';

  @Column({ type: 'date', nullable: true })
  dueDate: string;

  @DeleteDateColumn({ select: false })
  deletedAt: Date;

  @ManyToOne(() => User, (user) => user.tasks, { onDelete: 'CASCADE' })
  user: User;
}
