import type { Fields } from './model'

export const library: Omit<Fields, 'date'>[] = [
  { name: 'Сменить постельное бельё', category: 'Дом', icon: 'laundry', period: 7 },
  { name: 'Полить комнатные растения', category: 'Растения', icon: 'plant', period: 7 },
  { name: 'Почистить стиральную машину', category: 'Техника', icon: 'sparkles', period: 30 },
  { name: 'Заменить фильтр для воды', category: 'Дом', icon: 'filter', period: 30 },
  { name: 'Заменить зубную щётку', category: 'Здоровье', icon: 'heart', period: 90 },
  { name: 'Помыть миски питомца', category: 'Питомцы', icon: 'paw', period: 2 },
  { name: 'Помыть холодильник', category: 'Техника', icon: 'sparkles', period: 30 },
  { name: 'Почистить фильтр пылесоса', category: 'Техника', icon: 'tool', period: 30 },
]
