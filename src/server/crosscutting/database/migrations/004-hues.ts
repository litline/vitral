/** The colors were the ten of Lucernario, and now they are the seven of Litline: each one becomes the closest */
export const HUES = [
    `update tags set hue = case hue
        when 'sky' then 'blue'
        when 'water' then 'blue'
        when 'sage' then 'green'
        when 'lime' then 'green'
        when 'honey' then 'yellow'
        when 'peach' then 'orange'
        when 'coral' then 'red'
        when 'rose' then 'pink'
        when 'mauve' then 'pink'
        when 'mist' then 'gray'
        else hue
    end`,
];
