(() => {
    const trend = document.querySelector('.trend');
    if (!trend) return;

    const fmt = value => value.toLocaleString('en-US');
    const ago = n => n ? n === 1 ? 'Yesterday' : n + ' days ago' : 'Today';

    function point(parent, x, label) {
        const item = document.createElement('button');
        item.type = 'button';
        item.style.left = x + '%';
        item.setAttribute('aria-label', label);
        item.className = 'point' + (x < 25 ? ' first' : x > 75 ? ' last' : '');
        parent.append(item);
        return item;
    }

    function drawMembers(values) {
        const data = values.filter(n => n != null);
        if (!data.length) {
            trend.textContent = 'No membership counts available.';
            return;
        }
        const low = Math.min(...data);
        const high = Math.max(...data);
        const step = Math.max(1, Math.ceil((high - low) / 3));
        const base = Math.max(0, low - Math.floor((3 * step - high + low) / 2));
        const y = n => 100 - (n - base) * 100 / (3 * step);
        const segments = [];
        const span = values.length - 1;
        const position = age => span ? 100 - age * 100 / span : 50;
        trend.classList.toggle('dense', span > 21);
        trend.style.setProperty('--spacing', Math.min(100, 100 / (span || 1)) + '%');
        for (let i = 0; i <= 3; i++) {
            const line = document.createElement('div');
            line.className = 'gridline';
            line.style.bottom = (i * 100 / 3) + '%';
            line.textContent = fmt(base + i * step);
            trend.append(line);
        }
        const intervals = Math.min(span, 6);
        for (let i = 0; i <= intervals; i++) {
            const age = intervals ? Math.round(span * i / intervals) : 0;
            const tick = document.createElement('small');
            tick.style.left = position(age) + '%';
            tick.textContent = age ? age + 'd' : 'Today';
            trend.append(tick);
        }

        if (data.length === 1 && data[0] === 0) return;
        values.forEach((value, i) => {
            if (value == null) return;
            const age = span - i;
            const x = position(age);
            const height = y(value);
            // Break the line instead of interpolating across missed snapshots.
            if (values[i - 1] == null) segments.push([]);
            segments[segments.length - 1].push([x, height]);
            const dot = point(trend, x, ago(age) + ' · ' + fmt(value) + (value === 1 ? ' member' : ' members'));
            dot.style.setProperty('--level', height + '%');
        });
        const lines = segments.map(segment => {
            const start = segment[0][0];
            const end = segment[segment.length - 1][0];
            const line = segment.join(' ');
            return `
              <polygon points="${start},100 ${line} ${end},100" fill="url(#amber)"/>
              <polyline points="${line}" fill="none" stroke="#ffb347" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
        });
        trend.insertAdjacentHTML('afterbegin', `
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <linearGradient id="amber" x2="0" y2="1">
              <stop stop-color="#ffa733" stop-opacity=".36"/>
              <stop offset="1" stop-color="#ffa733" stop-opacity=".01"/>
            </linearGradient>
            ${lines.join('')}
          </svg>`);
    }

    function drawMovement(chart, days) {
        const max = Math.max(1, ...days.flatMap(day => [day.joined, day.departed]));
        const sum = (key, sign) => days.length ? sign + fmt(days.reduce((total, day) => total + day[key], 0)) : '—';
        chart.innerHTML = `
          <div class="legend">
            <div><strong class="gain">${sum('joined', '+')}</strong> Joined</div>
            <div><strong class="loss">${sum('departed', '−')}</strong> Departed</div>
          </div>
          <div class="bars"></div>
          <div class="ends"><small>29 days ago</small><small>Today</small></div>`;
        const bars = chart.querySelector('.bars');
        days.forEach(({joined, departed}, i) => {
            const bar = point(bars, (i + 0.5) * 100 / days.length,
                ago(29 - i) + ' · ' + fmt(joined) + ' joined, ' + fmt(departed) + ' departed');
            for (const count of [joined, departed]) {
                const part = document.createElement('i');
                part.style.height = count ? 'max(2px, ' + count * 48 / max + '%)' : '0';
                bar.append(part);
            }
        });
        if (!days.some(day => day.joined || day.departed)) {
            bars.textContent = days.length ? 'No recorded changes' : 'No activity snapshot yet.';
        }
    }

    drawMembers(JSON.parse(trend.dataset.series));
    const chart = document.querySelector('.movement');
    if (chart) drawMovement(chart, JSON.parse(chart.dataset.days));
})();
