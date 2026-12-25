// 仅处理当前页面传入的设备事件。时间单位为毫秒，加速度为 m/s²，角度为度。
(function () {
  'use strict';

  const { abs, exp, hypot, min, max } = Math;
  const finite = Number.isFinite;
  const vector = v => v && finite(v.x) && finite(v.y) && finite(v.z);
  const component = v => finite(v) ? v : 0;
  const wrap = a => (a % 360 + 360) % 360;
  const delta = (a, b) => wrap(a - b + 180) - 180;
  const gain = (dt, tau) => 1 - exp(-dt / tau);
  const rad = Math.PI / 180;
  // 脚本派发的 Event 自带构造时间。回放另有时钟，只有显式提供的采样时间可用。
  const sourceStamp = event => event?.isTrusted === false && !Object.hasOwn(event, 'timeStamp')
    ? undefined : event?.timeStamp;

  function projectedTop(beta, gamma, angle) {
    if (!finite(beta) || !finite(gamma) || abs(beta) > 180 || abs(gamma) > 90) return null;
    const b = beta * rad, g = gamma * rad, a = angle * rad;
    const up = Math.cos(b) * Math.cos(g);
    if (up <= .15) return null; // 屏幕接近竖直或朝下
    // W3C Z-X'-Y'' 旋转：屏幕上沿在设备坐标中为 (sin a, cos a, 0)。
    // 先做 Y、X 旋转并投影到水平面。Z 轴的 alpha 与罗盘正方向相反。
    const x = Math.sin(a) * Math.cos(g);
    const y = Math.sin(a) * Math.sin(b) * Math.sin(g) + Math.cos(a) * Math.cos(b);
    return { offset: Math.atan2(x, y) / rad, weight: min(1, (up - .15) / .35) };
  }

  function absoluteDirection({ alpha, beta, gamma }, angle) {
    if (!finite(alpha) || alpha < 0 || alpha >= 360) return null;
    // 旧接口只有 alpha 时保留低权重估计，无法验证手机姿态。
    if (beta === undefined && gamma === undefined) return { target: wrap(angle - alpha), score: .4 };
    const top = projectedTop(beta, gamma, angle);
    return top && { target: wrap(top.offset - alpha), score: .75 * top.weight };
  }

  function create() {
    let bearing, quality, readingAt, screen, pending, absolute, orientationStamp, orientationOrigin;
    let source, sampleAt, axis, xPower, yPower, zPower, fast, smooth, baseline, activity;
    let rotation, rapid, intensity, swinging, vertical, level, third, fourth, drift, bias;
    let high, peakAt, riseAt, lastPeak, period, steady;
    let stride = .68;
    let gyroAt, gyroSince, turnBudget, lastNonzero, reference, quietSince;
    let facing, arc, stepAt, stepBearing, stillAt, motionStamp, stampOrigin, previousRate;

    function clearArc() {
      facing = arc = stepBearing = stillAt = motionStamp = stampOrigin = previousRate = null;
    }
    function clearTurn() {
      clearArc();
      gyroAt = gyroSince = lastNonzero = reference = null;
      turnBudget = 0;
    }
    // Three-axis speed only bounds possible compass changes. It cannot
    // distinguish turning from swinging and is never used to infer a turn.
    function noteTurn(spin, speed, now) {
      if (!spin || ![spin.alpha, spin.beta, spin.gamma].every(finite)) {
        if (gyroAt !== null) clearTurn();
        return;
      }
      if (gyroAt === null || now < gyroAt || now - gyroAt > 130) {
        clearTurn();
        gyroSince = now;
      } else turnBudget += speed * (now - gyroAt) / 1000;
      if (speed > .25) lastNonzero = now;
      gyroAt = now;
    }
    function inconsistentTurn(target, now, angle) {
      if (gyroAt === null || now < gyroAt || now - gyroAt > 130 || now - gyroSince < 300 ||
          lastNonzero === null || now - lastNonzero > 2000 || angle !== screen) {
        reference = null;
        return false;
      }
      // Give the next location refresh a chance to corroborate the change.
      if (reference && now >= reference.at && now - reference.at < 3500) {
        const change = abs(delta(target, reference.target));
        if (change > 45 && change > 22 + 1.8 * turnBudget) return true;
      }
      // The two event streams can be offset by a few frames.
      turnBudget = reference ? turnBudget * exp(-max(0, now-reference.at) / 180) : 0;
      reference = {target, at:now};
      return false;
    }

    // 浏览器事件时钟与回调使用的绝对时间起点不同。排除延迟送达的一批旧帧。
    function timely(now, stamp) {
      return stamp === undefined || (finite(stamp) && stamp >= 0 &&
        (stampOrigin === null || abs(now - stamp - stampOrigin) <= 150));
    }

    // 绝对方向独立判重。源时刻同时控制安卓的确认间隔和罗盘过期时间。
    function orientationTime(event, now) {
      const stamp = sourceStamp(event);
      if (stamp === undefined) return now;
      if (!finite(stamp) || stamp < 0 || (orientationStamp !== null && stamp <= orientationStamp)) return null;
      const origin = stamp >= 1e12 ? 0 : event.isTrusted && finite(window.performance?.timeOrigin)
        ? window.performance.timeOrigin : orientationOrigin ?? stampOrigin ?? (now - stamp);
      const at = origin + stamp;
      if (abs(now - at) > 150 || (readingAt !== null && at < readingAt)) return null;
      orientationStamp = stamp;
      orientationOrigin = origin;
      return min(now, at);
    }

    // 转前必须有一段可信绝对方向。罗盘短暂失效不续期，也不妨碍正在进行的转动。
    function noteFacing(now, receivedAt) {
      if (heading(now).confidence < .52) return;
      if (still(receivedAt)) stillAt = now;
      if (arc && now - arc.at >= 300 && abs(delta(bearing, arc.from)) < 120) arc = null;
      const stable = facing && now - facing.at <= 600 && abs(delta(bearing, facing.value)) <= 12;
      facing = { value: bearing, at: now, since: stable ? facing.since : now };
    }

    // DeviceMotion.rotationRate 的 alpha/beta/gamma 分别绕设备的 x/y/z 轴。
    // 只积短时、有符号的重力轴分量。两平台重力符号可能相反，故不猜左右或绝对北向。
    function traceTurn(now, event, speed, x, y, z, g, linear) {
      const stamp = sourceStamp(event), spin = event.rotationRate, a = event.acceleration;
      if (!timely(now, stamp) || (motionStamp != null &&
          (stamp === undefined || stamp <= motionStamp || stamp - motionStamp > 150))) return clearArc();
      const dt = motionStamp == null ? now - sampleAt : stamp - motionStamp;
      motionStamp = stamp;
      if (stamp !== undefined && stampOrigin === null) stampOrigin = now - stamp;
      if (abs(g - 9.80665) > (linear ? 1.2 : 3.8) || abs(z) < .8 * g || speed > 330 ||
          (linear && hypot(a.x, a.y, a.z) > 6)) return clearArc();
      const rate = (spin.alpha * x + spin.beta * y + spin.gamma * z) / g;
      // 竖起手机、翻腕、横向猛甩都使本段失效。
      if (speed * speed - rate * rate > 70 * 70) return clearArc();
      const change = previousRate === null ? 0 : (previousRate + rate) * dt / 2000;
      previousRate = rate;
      if (!arc) {
        if (abs(rate) < 38 || now - gyroSince < 300 || stepAt === null ||
            !facing || now < facing.at || now - facing.at > 1200 || facing.at - facing.since < 160) return;
        // 停步后转身，须在转前仍然静止且朝向与上次确认迈步时相符。
        if (now - stepAt > 1500 && (now - stepAt > 30000 || stepBearing === null ||
            stillAt === null || now - stillAt > 600 || abs(delta(stepBearing, facing.value)) > 25)) return;
        arc = { from: facing.value, start: sampleAt, at: now, x: x/g, y: y/g, z: z/g,
          sign: Math.sign(rate), net: 0, peak: 0, end: null };
        facing = null;
      }
      if ((arc.x * x + arc.y * y + arc.z * z) < .92 * g || still(now)) return clearArc();
      arc.net += arc.sign * change;
      if (arc.end !== null) {
        // 转完后只检查有没有再次转开。后续步伐和零星抖动都不延长证据期限。
        if (now - arc.at > 5000 || abs(arc.net - arc.end) > 20) arc = null;
        return;
      }
      arc.peak = max(arc.peak, arc.net);
      if (arc.peak - arc.net > 18 || arc.net > 215 || arc.at - arc.start > 3000) return clearArc();
      if (arc.sign * rate >= 30) arc.at = now;
      if (now - arc.at < 300) return;
      if (arc.at - arc.start < 500 || arc.net < 145) arc = null;
      else arc.end = arc.net;
    }

    function turn(now) {
      if (!arc || arc.end === null || !finite(now) || now < gyroAt || now - gyroAt > 130 ||
          now - arc.at > 5000 || stepAt <= arc.at || now - stepAt > 1350 || !steady ||
          swinging || rotation > 45) return null;
      return { angle: min(arc.end, 360 - arc.end), at: arc.at, reverse: true };
    }

    function stop() {
      clearTurn();
      quietSince = null;
      source = axis = null;
      xPower = yPower = zPower = activity = high = period = 0;
      rotation = rapid = intensity = vertical = third = fourth = drift = bias = 0;
      level = 1;
      swinging = steady = false;
      lastPeak = sampleAt = stepAt = null;
    }

    function dropHeading() {
      reference = null;
      pending = absolute = bearing = readingAt = null;
      quality = 0;
    }

    function clearHeading() {
      clearArc();
      dropHeading();
    }

    function reset() {
      stop();
      screen = orientationStamp = orientationOrigin = null;
      clearHeading();
    }
    reset();

    // Safari 给出设备顶部相对磁北的方向。普通 alpha 可能仅相对启动时的方向。
    function orientation(event, receivedAt, angle = 0) {
      if (!finite(receivedAt)) return;
      const compass = event?.webkitCompassHeading, accuracy = event?.webkitCompassAccuracy;
      // Android 的并发相对角不占用同一时刻的绝对读数。
      if (!finite(compass) && event?.absolute !== true) {
        if (!absolute) dropHeading();
        return;
      }
      const now = orientationTime(event, receivedAt);
      if (now === null) return;
      const rotation = finite(angle) ? wrap(angle) : 0;
      const dt = now - readingAt;
      if (rotation !== screen || dt < 0) clearArc();
      let target, score;
      if (finite(compass)) {
        if (compass < 0 || compass > 360 ||
            (accuracy != null && (!finite(accuracy) || accuracy < 0 || accuracy > 50))) return dropHeading();
        absolute = null;
        score = finite(accuracy) ? min(.95, 1 - accuracy / 55) : .4;
        // Horizontal projection matters on a tilted phone in landscape.
        if (event.beta != null && event.gamma != null) {
          const top = projectedTop(event.beta, event.gamma, rotation);
          if (!top) return clearHeading();
          target = wrap(compass + top.offset);
          score *= top.weight;
        } else {
          target = wrap(compass + rotation);
          const tilt = rotation % 180 ? event.gamma : event.beta;
          if (finite(tilt)) score *= min(1, max(0, (85 - abs(tilt)) / 25));
        }
      } else {
        const sample = absoluteDirection(event, rotation);
        if (!sample) return dropHeading();
        ({ target, score } = sample);
        // 没有精度字段，需四次相近读数。确认间隔至少 80 ms，避免两类事件重复计入。
        if (score < .52) absolute = null;
        else if (!absolute || dt < 0 || dt > 600 || rotation !== screen ||
            abs(delta(target, absolute.value)) > 12 || abs(delta(target, bearing)) > 15) {
          absolute = { value: target, at: now, count: 1 };
        } else if (now - absolute.at >= 80) {
          absolute.value = target;
          absolute.at = now;
          absolute.count++;
        }
        if (!absolute || absolute.count < 4) score = min(score, .4);
      }
      if (inconsistentTurn(target, receivedAt, rotation)) {
        quality = min(quality,.12);
        absolute = pending = null;
        return;
      }
      if (bearing == null || dt < 0 || dt > 1200 || rotation !== screen) {
        // The accelerometer axes did not change when the display rotated.
        // Keep gait and phone swing evidence through a screen change.
        screen = rotation;
        bearing = target;
        quality = score;
      } else {
        const change = delta(target, bearing);
        // 单次磁场跳变先降权，连续读数一致再采用新方向。
        if (abs(change) > 55 && dt < 280) {
          quality = min(quality, .15);
          if (!pending || abs(delta(target, pending.value)) > 25) pending = { value: target, at: now };
          if (now - pending.at < 120) return;
          bearing = target;
          quality = min(score, .35);
        } else {
          bearing = wrap(bearing + gain(dt, 125) * change);
          score *= max(.2, 1 - abs(change) / 70);
          quality = min(score, quality + gain(dt, 220) * (score - quality));
        }
      }
      pending = null;
      readingAt = now;
      noteFacing(now, receivedAt);
    }

    function heading(now) {
      const age = now - readingAt;
      if (bearing == null || !finite(now) || age < 0 || age >= 2000) return { heading: null, confidence: 0 };
      // 放在裤袋里随腿摆动时，稳定的罗盘读数也不能代表行进方向。
      const stable = swinging ? .15 : max(.15, min(1, (75 - rotation) / 45, (level - .1) / .4));
      return { heading: bearing, confidence: quality * stable * min(1, (2000 - age) / 1400) };
    }
    // Absence of steps alone is not evidence of a stop. Require recent,
    // continuous gravity measurements with very little motion.
    function still(now) {
      return quietSince !== null && now >= sampleAt && now-sampleAt <= 200 &&
        now-quietSince >= 2200 && intensity < .12;
    }

    // 只给出线性加速度时，保留主振动轴的符号，直接取模会把一次起伏算成两步。
    function dominantAxis(a, dt) {
      const k = gain(dt, 400);
      xPower += k * (a.x * a.x - xPower);
      yPower += k * (a.y * a.y - yPower);
      zPower += k * (a.z * a.z - zPower);
      const power = max(xPower, yPower, zPower);
      const current = axis === 'x' ? xPower : axis === 'y' ? yPower : zPower;
      if (axis == null || power > 2 * current) axis = power === zPower ? 'z' : power === yPower ? 'y' : 'x';
      return a[axis];
    }

    // 步频只调节已确认的一步的长度，绝不按时间推算步数。
    const adjustment = () => period ? .20 * (1000 / period - 1.8) : 0;
    function calibrate(metersPerStep) {
      if (finite(metersPerStep) && metersPerStep >= .36 && metersPerStep <= .98) {
        stride = max(.48, min(.83, stride + .25 * (metersPerStep - adjustment() - stride)));
      }
    }

    function confirm(now) {
      const interval = peakAt - lastPeak;
      const first = lastPeak == null;
      lastPeak = peakAt;
      // 过快也更新峰时刻，防止把高频摇动隔次误认成正常步频。
      if (first || interval < 360 || interval > 1350) {
        period = 0;
        steady = false;
        return null;
      }
      // 至少连续两个相近的间隔。以较长的间隔为基准，兼容逐渐加快和放慢。
      if (!period || abs(interval - period) > max(160, max(interval, period) * .31)) {
        period = interval;
        steady = false;
        return null;
      }
      period += .5 * (interval - period);
      // 取放手机也可能带来两三次起伏，持续摆动时需多确认一个间隔。
      if (!steady) {
        steady = true;
        if (swinging) return null;
      }
      // 低通会削弱快速振动，接近步行频率上限时收紧持续振幅限制。
      if (period < 450 && intensity > 2.5) return null;
      const sample = heading(now);
      stepAt = peakAt;
      stepBearing = sample.confidence >= .52 ? sample.heading : null;
      return { meters: max(.38, min(.92, stride + adjustment())), ...sample, at: now };
    }

    function motion(event, now) {
      if (!finite(now)) return null;
      const total = event?.accelerationIncludingGravity, a = event?.acceleration, spin = event?.rotationRate;
      const linear = vector(a), gravity = vector(total) && (total.x !== 0 || total.y !== 0 || total.z !== 0);
      if (!gravity) clearArc();
      if (!linear && !gravity) return null;
      const mode = gravity ? 'total' : 'linear';
      const dt = now - sampleAt;
      if (dt === 0 && sampleAt !== null) return null;
      // 缺少一两帧重力向量时等待恢复，避免两个坐标轴之间来回切换。
      if (source === 'total' && !gravity && dt > 0 && dt < 150) return null;
      if (dt < 0 || dt > 250 || mode !== source) stop();
      // 裤袋里的手机会随腿摆动，短暂的大角速度和冲击不能打断整段步频。
      // 用最近一段时间的角速度与快速转动占比区分摆动和持续猛转。
      const speed = spin ? hypot(component(spin.alpha), component(spin.beta), component(spin.gamma)) : 0;
      noteTurn(spin, speed, now);
      const k = gain(sampleAt == null ? 20 : dt, 430);
      rotation += k * (min(300, speed) - rotation);
      rapid += k * ((speed > 155 ? 1 : 0) - rapid);
      swinging = gravity && linear && rotation > (swinging ? 32 : 52);
      let signal;
      if (gravity) {
        signal = hypot(total.x, total.y, total.z) - 9.80665;
        if (abs(signal)>.26 || speed>18 || (linear && hypot(a.x,a.y,a.z)>.42)) quietSince=null;
        else if (quietSince===null) quietSince=now;
        const x = linear ? total.x - a.x : total.x, y = linear ? total.y - a.y : total.y;
        const z = linear ? total.z - a.z : total.z;
        const g = linear ? hypot(x, y, z) : signal + 9.80665;
        if (gyroAt === now) traceTurn(now, event, speed, x, y, z, g, linear);
        // iOS 通常同时给出两组向量，可在重力轴上投影，排除手机的左右晃动。
        if (linear) {
          if (abs(g - 9.80665) < .45) {
            const along = (a.x * x + a.y * y + a.z * z) / g;
            level += k * (abs(z) / g - level);
            vertical += k * (min(8, abs(along)) - vertical);
            if ((!swinging || vertical < .45) && (a.x || a.y || a.z)) signal = along;
          }
        }
      } else {
        signal = dominantAxis(a, sampleAt == null ? 20 : dt);
      }
      signal = max(-8, min(8, signal));
      if (sampleAt == null) {
        fast = smooth = baseline = signal;
        source = mode;
        sampleAt = now;
        return null;
      }
      sampleAt = now;
      // 时间常数独立于回调频率。两级低通抑制尖峰，减掉慢变基线。
      const low = gain(dt, 55);
      fast += (swinging ? low : gain(dt, 50)) * (signal - fast);
      smooth += (swinging ? low : gain(dt, 45)) * (fast - smooth);
      baseline += k * (smooth - baseline);
      let wave = smooth - baseline;
      intensity += gain(dt, 590) * (abs(wave) - intensity);
      // 摆动时用总加速度的模长，进一步抑制低频摆动和落脚的多次冲击。
      if (swinging) {
        third += low * (wave - third);
        fourth += low * (third - fourth);
        drift += gain(dt, 180) * (fourth - drift);
        bias += gain(dt, 120) * (fourth - drift - bias);
        wave = fourth - drift - bias;
      } else third = fourth = drift = bias = 0;
      activity += gain(dt, 520) * (abs(wave) - activity);
      if (intensity > 3.1 || rapid > .76 || rotation > 200) {
        high = period = 0;
        steady = false;
        lastPeak = null;
        return null;
      }
      const gate = max(.14, activity * .48);
      if (high && now - riseAt > 800) high = 0;
      if (wave > gate) {
        if (!high) riseAt = now;
        if (wave > high) {
          peakAt = now;
          high = wave;
        }
      } else if (high && wave < -gate && high - wave >= max(.46, activity * 1.25)) {
        high = 0;
        if (now - riseAt >= 65) return confirm(now);
      }
      return null;
    }
    return { motion, orientation, heading, turn, still, calibrate, clearHeading, reset };
  }

  window.CPMotion = { create };
})();
