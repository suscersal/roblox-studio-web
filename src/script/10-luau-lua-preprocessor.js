        // ====================== Luau -> Lua preprocessor ======================

        // [{type:'code'|'skip', text}] — 'skip' are strings ('...','"...",
        function splitLuaSegments(src) {
            const segs = [];
            let i = 0, n = src.length, start = 0;
            const flushCode = (end) => { if (end > start) segs.push({ type: 'code', text: src.slice(start, end) }); };
            while (i < n) {
                const c = src[i];
                if (c === '-' && src[i + 1] === '-') {
                    flushCode(i);
                    let j = i + 2;
                    const lb = matchLuaLongBracket(src, j);
                    if (lb) j = lb.end;
                    else { while (j < n && src[j] !== '\n') j++; }
                    segs.push({ type: 'skip', text: src.slice(i, j) });
                    i = j; start = j; continue;
                }
                if (c === '"' || c === "'") {
                    flushCode(i);
                    let j = i + 1;
                    while (j < n && src[j] !== c) { if (src[j] === '\\') j++; j++; }
                    j = Math.min(j + 1, n);
                    segs.push({ type: 'skip', text: src.slice(i, j) });
                    i = j; start = j; continue;
                }
                if (c === '[') {
                    const lb = matchLuaLongBracket(src, i);
                    if (lb) {
                        flushCode(i);
                        segs.push({ type: 'skip', text: src.slice(i, lb.end) });
                        i = lb.end; start = lb.end; continue;
                    }
                }
                i++;
            }
            flushCode(n);
            return segs;
        }
        // [=*[ ... ]=*] — a Lua long string/comment. null if at
        // position i there is no such construct (a lone '[' is just a bracket).
        function matchLuaLongBracket(src, i) {
            if (src[i] !== '[') return null;
            let j = i + 1, eq = 0;
            while (src[j] === '=') { eq++; j++; }
            if (src[j] !== '[') return null;
            j++;
            const close = ']' + '='.repeat(eq) + ']';
            const idx = src.indexOf(close, j);
            return { end: idx === -1 ? src.length : idx + close.length };
        }

        // The right-hand side of "s ..= 'text'" is partly a string segment, so expandCompoundAssign must see it: the strings are
        // masked with placeholders while it runs (a comment still ends the run: a trailing "-- note" must stay outside of "(...)").
        function expandCompoundAcrossStrings(segs) {
            const out = [];
            let buf = '', strs = [];
            const flush = () => {
                if (!buf) return;
                const parts = expandCompoundAssign(buf).split(/\u0001(\d+)\u0002/);
                parts.forEach((p, i) => {
                    if (i % 2) out.push({ type: 'skip', text: strs[+p] });
                    else if (p) out.push({ type: 'code', text: p });
                });
                buf = ''; strs = [];
            };
            for (const seg of segs) {
                if (seg.type === 'code') buf += seg.text;
                else if (seg.text.startsWith('--')) { flush(); out.push(seg); }
                else { strs.push(seg.text); buf += '\u0001' + (strs.length - 1) + '\u0002'; }
            }
            flush();
            return out;
        }

        // "x OP= y" -> "x = x OP (y)" — only inside code segments.
        function expandCompoundAssign(code) {
            const opRe = /([+\-*/%^]|\.\.|\/\/)=(?!=)/g;
            const lvRe = /([A-Za-z_][A-Za-z0-9_]*(?:\s*\.\s*[A-Za-z_][A-Za-z0-9_]*|\s*\[[^\[\]]*\])*)\s*$/;
            let out = '', last = 0, m;
            while ((m = opRe.exec(code))) {
                const opStart = m.index, opEnd = opStart + m[0].length, op = m[1];
                let ls = opStart;
                while (ls > 0 && /\s/.test(code[ls - 1])) ls--;
                const lvMatch = lvRe.exec(code.slice(0, ls));
                if (!lvMatch) continue; // doesn't look like an lvalue — not our case, leave as is
                const lvalue = lvMatch[1];
                const lvStartIdx = lvMatch.index;
                let re = opEnd, depth = 0;
                while (re < code.length) {
                    const ch = code[re];
                    if (ch === '(' || ch === '[' || ch === '{') depth++;
                    else if (ch === ')' || ch === ']' || ch === '}') { if (depth === 0) break; depth--; }
                    else if (depth === 0 && (ch === ';' || ch === '\n')) break;
                    else if (depth === 0 && /[A-Za-z_]/.test(ch) && !/[A-Za-z0-9_]/.test(code[re - 1] || ' ') &&
                             /^(?:end|else|elseif|until)(?![A-Za-z0-9_])/.test(code.slice(re, re + 7))) break;
                    re++;
                }
                const rhs = code.slice(opEnd, re).trim();
                out += code.slice(last, lvStartIdx) + `${lvalue} = ${lvalue} ${op} (${rhs})`;
                last = re;
                opRe.lastIndex = re;
            }
            out += code.slice(last);
            return out;
        }

        // "for k, v in EXPR do" -> "for k, v in __geniter(EXPR) do"
        // (Luau generic for). A numeric for ("for i = 1, n do") is not touched.
        function expandGenericFor(segs) {
            const tokRe = /[A-Za-z_][A-Za-z0-9_]*|[()\[\]{}]/g;
            let stage = null, depth = 0;   // stage: null | 'names' | 'expr'
            for (const seg of segs) {
                if (seg.type !== 'code') continue;
                let out = '', last = 0, m;
                tokRe.lastIndex = 0;
                while ((m = tokRe.exec(seg.text))) {
                    const w = m[0], idx = m.index, end = idx + w.length;
                    if (stage === null) {
                        if (w === 'for') stage = 'names';
                    } else if (stage === 'names') {
                        if (w === 'in') {
                            out += seg.text.slice(last, end) + ' __geniter(';
                            last = end; stage = 'expr'; depth = 0;
                        } else if (w === 'do') {
                            stage = null; // numeric for
                        }
                    } else { // expr
                        if (w === '(' || w === '[' || w === '{') depth++;
                        else if (w === ')' || w === ']' || w === '}') depth--;
                        else if (w === 'do' && depth <= 0) {
                            out += seg.text.slice(last, idx) + ') ';
                            last = idx; stage = null;
                        }
                    }
                }
                out += seg.text.slice(last);
                seg.text = out;
            }
        }

        // continue -> goto __continue_N + a label before the closing end/until
        function expandContinue(src) {
            const segs = splitLuaSegments(src);
            let loopId = 0;
            const stack = [];
            let pendingLoopDo = false;
            const wordRe = /[A-Za-z_][A-Za-z0-9_]*/g;
            for (const seg of segs) {
                if (seg.type !== 'code') continue;
                let out = '', last = 0;
                wordRe.lastIndex = 0;
                let m;
                while ((m = wordRe.exec(seg.text))) {
                    const w = m[0], idx = m.index;
                    // `return` must be the last statement of a block, and the ::__continue_N:: label before the loop's `end`
                    // comes after it -> "'end' expected near '::'". Inside loops we wrap return in do ... end.
                    if ((w === 'end' || w === 'else' || w === 'elseif' || w === 'until') &&
                        stack.length && stack[stack.length - 1].kind === 'ret') {
                        stack.pop();
                        out += seg.text.slice(last, idx) + ' end ';
                        last = idx;
                    }
                    if (w === 'return') {
                        let inLoop = false;
                        for (let k = stack.length - 1; k >= 0; k--) {
                            if (stack[k].kind === 'function') break;
                            if (stack[k].kind === 'loop' || stack[k].kind === 'repeat') { inLoop = true; break; }
                        }
                        if (inLoop) {
                            out += seg.text.slice(last, idx) + 'do return';
                            stack.push({ kind: 'ret' });
                            last = idx + w.length; continue;
                        }
                    }
                    if (w === 'for' || w === 'while') {
                        stack.push({ kind: 'loop', id: ++loopId, continueUsed: false });
                        pendingLoopDo = true;
                        out += seg.text.slice(last, idx) + w; last = idx + w.length; continue;
                    }
                    if (w === 'repeat') {
                        stack.push({ kind: 'repeat', id: ++loopId, continueUsed: false });
                        out += seg.text.slice(last, idx) + w; last = idx + w.length; continue;
                    }
                    if (w === 'if' || w === 'function') {
                        stack.push({ kind: w === 'if' ? 'if' : 'function' });
                        out += seg.text.slice(last, idx) + w; last = idx + w.length; continue;
                    }
                    if (w === 'do') {
                        if (pendingLoopDo) pendingLoopDo = false;
                        else stack.push({ kind: 'do' });
                        out += seg.text.slice(last, idx) + w; last = idx + w.length; continue;
                    }
                    if (w === 'until') {
                        out += seg.text.slice(last, idx);
                        const frame = stack.pop();
                        if (frame && frame.continueUsed) out += `::__continue_${frame.id}:: `;
                        out += 'until'; last = idx + w.length; continue;
                    }
                    if (w === 'end') {
                        out += seg.text.slice(last, idx);
                        const frame = stack.pop();
                        if (frame && frame.kind === 'loop' && frame.continueUsed) out += `::__continue_${frame.id}:: `;
                        out += 'end'; last = idx + w.length; continue;
                    }
                    if (w === 'continue') {
                        out += seg.text.slice(last, idx);
                        let target = null;
                        for (let k = stack.length - 1; k >= 0; k--) {
                            if (stack[k].kind === 'function') break; // continue doesn't cross a function
                            if (stack[k].kind === 'loop' || stack[k].kind === 'repeat') { target = stack[k]; break; }
                        }
                        out += target ? (target.continueUsed = true, `goto __continue_${target.id}`) : w;
                        last = idx + w.length; continue;
                    }
                }
                out += seg.text.slice(last);
                seg.text = out;
            }
            return segs.map(s => s.text).join('');
        }

        // ----- Luau: type annotations, "::" casts, type declarations, if-expressions -----
        // The tokenizer preserves whitespace and comments so that line numbers in
        // error messages stay the same as in the script source.
        function luauTokenize(src) {
            const toks = [], n = src.length;
            const wsRe = /\s+/y, idRe = /[A-Za-z_][A-Za-z0-9_]*/y;
            const numRe = /0[xX][0-9a-fA-F_]+|\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?/y;
            let i = 0;
            while (i < n) {
                const c = src[i];
                let m;
                wsRe.lastIndex = i;
                if ((m = wsRe.exec(src))) { toks.push({ t: 'ws', s: m[0] }); i += m[0].length; continue; }
                if (c === '-' && src[i + 1] === '-') {
                    let j = i + 2;
                    const lb = matchLuaLongBracket(src, j);
                    if (lb) j = lb.end; else { while (j < n && src[j] !== '\n') j++; }
                    toks.push({ t: 'com', s: src.slice(i, j) }); i = j; continue;
                }
                if (c === '"' || c === "'") {
                    let j = i + 1;
                    while (j < n && src[j] !== c) { if (src[j] === '\\') j++; j++; }
                    j = Math.min(j + 1, n);
                    toks.push({ t: 'str', s: src.slice(i, j) }); i = j; continue;
                }
                if (c === '[') {
                    const lb = matchLuaLongBracket(src, i);
                    if (lb) { toks.push({ t: 'str', s: src.slice(i, lb.end) }); i = lb.end; continue; }
                }
                idRe.lastIndex = i;
                if ((m = idRe.exec(src))) { toks.push({ t: 'id', s: m[0] }); i += m[0].length; continue; }
                numRe.lastIndex = i;
                if (c >= '0' && c <= '9' && (m = numRe.exec(src))) { toks.push({ t: 'num', s: m[0] }); i += m[0].length; continue; }
                if (src.substr(i, 3) === '...') { toks.push({ t: 'p', s: '...' }); i += 3; continue; }
                const two = src.substr(i, 2);
                if (two === '..' || two === '::' || two === '->' || two === '==' || two === '~=' || two === '<=' || two === '>=' || two === '//') {
                    toks.push({ t: 'p', s: two }); i += 2; continue;
                }
                toks.push({ t: 'p', s: c }); i++;
            }
            return toks;
        }

        // local x: T? = v / function f<T>(a: T, ...: U): R / v :: T / type X = {...} / export type ...
        function stripLuauTypes(src) {
            if (!/::|\btype\s+[A-Za-z_]|\blocal\s+[A-Za-z_]\w*\s*[:,]|\)\s*:|function[^()\n]*<|function[^()\n]*\([^()]*[A-Za-z_.]\s*:/.test(src)) return src;
            const toks = luauTokenize(src), N = toks.length, out = [];
            const isTrivia = (k) => toks[k].t === 'ws' || toks[k].t === 'com';
            const sig = (k) => { while (k < N && isTrivia(k)) k++; return k; };
            const isP = (k, s) => k < N && toks[k].t === 'p' && toks[k].s === s;
            const isId = (k, s) => k < N && toks[k].t === 'id' && (s === undefined || toks[k].s === s);
            const copy = (a, b) => { for (let k = a; k < b; k++) out.push(toks[k].s); };
            const dropTo = (a, b) => {   // cut out [a,b) but keep newlines
                let nl = 0;
                for (let k = a; k < b; k++) for (const ch of toks[k].s) if (ch === '\n') nl++;
                if (nl) out.push('\n'.repeat(nl));
            };
            const skipBalanced = (p, open, close) => {   // toks[p] — the opening bracket
                let depth = 0;
                for (; p < N; p++) {
                    if (isP(p, open)) depth++;
                    else if (isP(p, close)) { depth--; if (depth === 0) return p + 1; }
                }
                return N;
            };
            // returns the index right after the type starting at token p
            const skipType = (p) => {
                for (;;) {
                    p = sig(p);
                    if (isP(p, '...')) p = sig(p + 1);
                    if (isP(p, '<')) p = sig(skipBalanced(p, '<', '>'));   // a generic function type: <P, T>(a: P) -> T
                    if (p >= N) return N;
                    if (toks[p].t === 'str') p++;
                    else if (isP(p, '(')) {
                        p = skipBalanced(p, '(', ')');
                        const q = sig(p);
                        if (isP(q, '->')) p = skipType(q + 1);
                    } else if (isP(p, '{')) p = skipBalanced(p, '{', '}');
                    else if (isId(p)) {
                        if (toks[p].s === 'typeof' && isP(sig(p + 1), '(')) p = skipBalanced(sig(p + 1), '(', ')');
                        else {
                            p++;
                            while (isP(p, '.') && isId(p + 1)) p += 2;
                            if (isP(p, '<')) p = skipBalanced(p, '<', '>');
                            if (isP(p, '...')) p++;                      // a generic pack: T...
                        }
                    } else return p;
                    for (;;) { const q = sig(p); if (isP(q, '?')) p = q + 1; else break; }
                    const q = sig(p);
                    if (isP(q, '|') || isP(q, '&')) { p = q + 1; continue; }
                    return p;
                }
            };
            const prevSigIsDotOrColon = (k) => {
                k--;
                while (k >= 0 && isTrivia(k)) k--;
                return k >= 0 && toks[k].t === 'p' && (toks[k].s === '.' || toks[k].s === ':');
            };
            let i = 0;
            while (i < N) {
                const t = toks[i];
                if (t.t === 'id' && t.s === 'local') {
                    out.push('local'); i++;
                    let j = sig(i);
                    if (isId(j, 'function')) continue;
                    copy(i, j); i = j;
                    while (isId(i)) {
                        out.push(toks[i].s); i++;
                        const k = sig(i);
                        if (isP(k, ':')) { const e = skipType(k + 1); dropTo(i, e); i = e; }
                        const k2 = sig(i);
                        if (isP(k2, ',')) { copy(i, k2 + 1); i = k2 + 1; const k3 = sig(i); copy(i, k3); i = k3; continue; }
                        break;
                    }
                    continue;
                }
                if (t.t === 'id' && t.s === 'function') {
                    out.push('function'); i++;
                    let k = sig(i); copy(i, k); i = k;
                    while (isId(i) || isP(i, '.') || isP(i, ':')) { out.push(toks[i].s); i++; }
                    k = sig(i);
                    if (isP(k, '<')) { const e = skipBalanced(k, '<', '>'); dropTo(i, e); i = e; k = sig(i); }
                    copy(i, k); i = k;
                    if (isP(i, '(')) {
                        out.push('('); i++;
                        while (i < N && !isP(i, ')')) {
                            if (isP(i, ':')) { const e = skipType(i + 1); dropTo(i, e); i = e; continue; }
                            out.push(toks[i].s); i++;
                        }
                        if (i < N) { out.push(')'); i++; }
                        const r = sig(i);
                        if (isP(r, ':')) { const e = skipType(r + 1); dropTo(i, e); i = e; }
                    }
                    continue;
                }
                if (t.t === 'id' && (t.s === 'type' || t.s === 'export') && !prevSigIsDotOrColon(i)) {
                    let k = sig(i + 1);
                    if (t.s === 'export') { if (isId(k, 'type')) k = sig(k + 1); else k = -1; }
                    if (k >= 0 && isId(k)) {
                        let e = sig(k + 1);
                        if (isP(e, '=') || isP(e, '<')) {
                            if (isP(e, '<')) e = sig(skipBalanced(e, '<', '>'));
                            if (isP(e, '=')) { e = skipType(e + 1); dropTo(i, e); i = e; continue; }
                        }
                    }
                }
                if (t.t === 'p' && t.s === '::') { const e = skipType(i + 1); dropTo(i, e); i = e; continue; }
                out.push(t.s); i++;
            }
            return out.join('');
        }

        // Luau: "if c then a elseif c2 then b else d" as an EXPRESSION
        //   -> (function() if c then return (a) elseif c2 then return (b) else return (d) end end)()
        function expandIfExpressions(src) {
            if (!/(?:[=(,{\[+\-*\/%^#<>]|\.\.|\b(?:return|and|or|not))\s*if\b/.test(src)) return src;
            const toks = luauTokenize(src), N = toks.length;
            const isTrivia = (k) => toks[k].t === 'ws' || toks[k].t === 'com';
            const OPS = new Set(['=', '==', '~=', '<', '>', '<=', '>=', '(', ',', '{', '[', '..', '+', '-', '*', '/', '%', '^', '#', '//']);
            const OPWORDS = new Set(['return', 'and', 'or', 'not']);
            const prevSig = (k, lo) => { k--; while (k >= lo && isTrivia(k)) k--; return k >= lo ? k : -1; };
            // is the 'if' at position k an expression? lo — the start of the expression range (an 'if' right at the start is an expression too)
            const isExprIf = (k, lo, rangeIsExpr) => {
                const p = prevSig(k, lo);
                if (p < 0) return !!rangeIsExpr;
                const pt = toks[p];
                return (pt.t === 'p' && OPS.has(pt.s)) || (pt.t === 'id' && OPWORDS.has(pt.s));
            };
            const BLOCK_OPEN = new Set(['function', 'do', 'repeat']);
            // index of the expression's terminator token, starting from p
            const scanExpr = (p) => {
                let depth = 0, block = 0, nest = 0, prevOperand = false, nl = false;
                for (; p < N; p++) {
                    const t = toks[p];
                    if (t.t === 'ws') { if (t.s.indexOf('\n') >= 0) nl = true; continue; }
                    if (t.t === 'com') continue;
                    if (block > 0) {
                        if (t.t === 'id') {
                            if (BLOCK_OPEN.has(t.s)) block++;
                            else if (t.s === 'if' && !isExprIf(p, 0, false)) block++;
                            else if (t.s === 'end' || t.s === 'until') { block--; if (block === 0) { prevOperand = true; nl = false; } }
                        }
                        continue;
                    }
                    if (t.t === 'p') {
                        const s = t.s;
                        if (s === '(' || s === '[' || s === '{') { depth++; prevOperand = false; }
                        else if (s === ')' || s === ']' || s === '}') { if (depth === 0) return p; depth--; prevOperand = true; }
                        else if ((s === ',' || s === ';') && depth === 0) return p;
                        else prevOperand = (s === '...');
                        nl = false; continue;
                    }
                    if (depth > 0) { if (t.t === 'id' && t.s === 'function') block++; prevOperand = true; continue; }
                    if (t.t === 'num' || t.t === 'str') {
                        if (prevOperand && (nl || t.t === 'num')) return p;
                        prevOperand = true; nl = false; continue;
                    }
                    const w = t.s;
                    if (w === 'and' || w === 'or' || w === 'not') { prevOperand = false; nl = false; continue; }
                    if (w === 'if') {
                        if (prevOperand) return p;          // start of the next statement
                        nest++; prevOperand = false; nl = false; continue;
                    }
                    if (w === 'then' || w === 'elseif') { if (nest > 0) { prevOperand = false; nl = false; continue; } return p; }
                    if (w === 'else') { if (nest > 0) { nest--; prevOperand = false; nl = false; continue; } return p; }
                    if (w === 'function') { block++; prevOperand = false; nl = false; continue; }
                    if (w === 'end' || w === 'do' || w === 'until' || w === 'local' || w === 'return' ||
                        w === 'for' || w === 'while' || w === 'repeat' || w === 'break' || w === 'continue') return p;
                    if (w === 'nil' || w === 'true' || w === 'false') { if (prevOperand) return p; prevOperand = true; nl = false; continue; }
                    // an ordinary identifier
                    if (prevOperand) return p;               // two operands in a row — an expression boundary
                    prevOperand = true; nl = false;
                }
                return N;
            };
            const isId = (k, s) => k < N && toks[k].t === 'id' && toks[k].s === s;
            const rewrite = (a, b, rangeIsExpr) => {
                let out = '';
                let k = a;
                while (k < b) {
                    if (isId(k, 'if') && isExprIf(k, a, rangeIsExpr)) {
                        const r = parseIf(k, b);
                        if (r) { out += r.text; k = r.end; continue; }
                    }
                    out += toks[k].s; k++;
                }
                return out;
            };
            const parseIf = (k, limit) => {
                const parts = [];
                let p = k + 1;
                for (;;) {
                    const cEnd = scanExpr(p);
                    if (cEnd >= limit || !isId(cEnd, 'then')) return null;
                    const vStart = cEnd + 1, vEnd = scanExpr(vStart);
                    if (vEnd >= limit) return null;
                    parts.push({ c: [p, cEnd], v: [vStart, vEnd] });
                    if (isId(vEnd, 'elseif')) { p = vEnd + 1; continue; }
                    if (isId(vEnd, 'else')) {
                        const eStart = vEnd + 1, eEnd = Math.min(scanExpr(eStart), limit);
                        let text = '(function() ';
                        parts.forEach((pt, idx) => {
                            text += (idx === 0 ? 'if ' : ' elseif ') + rewrite(pt.c[0], pt.c[1], true) +
                                ' then return (' + rewrite(pt.v[0], pt.v[1], true) + ')';
                        });
                        text += ' else return (' + rewrite(eStart, eEnd, true) + ') end end)()';
                        return { text, end: eEnd };
                    }
                    return null;
                }
            };
            return rewrite(0, N, false);
        }

        // Luau literals missing from Lua 5.3: interpolation `text {expression}` -> ("text" .. tostring(expression)),
        // numbers with underscores 1_000_000 and binary 0b1010. Strings/comments are untouched; the line count is preserved
        // (line breaks inside `...` are written as \<newline>), so line numbers in errors stay correct.
        function expandLuauLiterals(src) {
            if (src.indexOf('`') < 0 && !/\d_|0[bB][01]/.test(src)) return src;   // fast path
            const n = src.length;
            const numRe = /0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?[\d_]+)?|\.\d[\d_]*(?:[eE][+-]?[\d_]+)?/y;
            const identRe = /[A-Za-z_][A-Za-z0-9_]*/y;
            const longOpen = (k) => {
                if (src[k] !== '[') return 0;
                let j = k + 1;
                while (src[j] === '=') j++;
                return src[j] === '[' ? j - k + 1 : 0;
            };
            const skipLong = (k, openLen) => {
                const close = ']' + '='.repeat(openLen - 2) + ']';
                const e = src.indexOf(close, k + openLen);
                return e < 0 ? n : e + close.length;
            };
            const skipQuoted = (k) => {
                const q = src[k];
                let j = k + 1;
                while (j < n && src[j] !== q && src[j] !== '\n') { if (src[j] === '\\') j++; j++; }
                return Math.min(j + 1, n);
            };
            let skipBraces;
            const skipBacktick = (k) => {            // index after the closing ` (takes nested {...} into account)
                let j = k + 1;
                while (j < n) {
                    const c = src[j];
                    if (c === '\\') { j += 2; continue; }
                    if (c === '`') return j + 1;
                    if (c === '{') j = skipBraces(j); else j++;
                }
                return n;
            };
            skipBraces = (k) => {                     // k — on '{'; the index after the matching '}'
                let depth = 0, j = k;
                while (j < n) {
                    const c = src[j];
                    if (c === '"' || c === "'") { j = skipQuoted(j); continue; }
                    if (c === '`') { j = skipBacktick(j); continue; }
                    if (c === '{') depth++;
                    else if (c === '}') { depth--; if (depth === 0) return j + 1; }
                    j++;
                }
                return n;
            };
            const convertInterp = (k) => {
                const end = skipBacktick(k);
                const bodyEnd = (src[end - 1] === '`') ? end - 1 : end;
                const pieces = [];
                let cur = '', j = k + 1;
                const flush = () => { if (cur !== '') { pieces.push('"' + cur + '"'); cur = ''; } };
                while (j < bodyEnd) {
                    const c = src[j];
                    if (c === '\\') {
                        const d = src[j + 1];
                        if (d === '`' || d === '{') cur += d;
                        else if (d === '"') cur += '\\"';
                        else cur += '\\' + (d === undefined ? '' : d);
                        j += 2;
                        continue;
                    }
                    if (c === '{') {
                        const e = skipBraces(j);
                        flush();
                        pieces.push('tostring(' + expandLuauLiterals(src.slice(j + 1, e - 1)) + ')');
                        j = e;
                        continue;
                    }
                    if (c === '"') cur += '\\"';
                    else if (c === '\n') cur += '\\\n';
                    else if (c !== '\r') cur += c;
                    j++;
                }
                flush();
                return { code: '(' + (pieces.length ? pieces.join(' .. ') : '""') + ')', end };
            };
            let out = '', i = 0;
            while (i < n) {
                const c = src[i];
                if (c === '-' && src[i + 1] === '-') {                   // comment
                    const lo = (src[i + 2] === '[') ? longOpen(i + 2) : 0;
                    let e;
                    if (lo) e = skipLong(i + 2, lo);
                    else { e = src.indexOf('\n', i); if (e < 0) e = n; }
                    out += src.slice(i, e); i = e; continue;
                }
                if (c === '"' || c === "'") { const e = skipQuoted(i); out += src.slice(i, e); i = e; continue; }
                if (c === '[') {
                    const lo = longOpen(i);
                    if (lo) { const e = skipLong(i, lo); out += src.slice(i, e); i = e; continue; }
                }
                if (c === '`') { const r = convertInterp(i); out += r.code; i = r.end; continue; }
                if (/[A-Za-z_]/.test(c)) {
                    identRe.lastIndex = i;
                    const m = identRe.exec(src);
                    out += m[0]; i += m[0].length; continue;
                }
                if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] || '') && src[i - 1] !== '.')) {
                    numRe.lastIndex = i;
                    const m = numRe.exec(src);
                    if (m) {
                        let tok = m[0];
                        if (tok.indexOf('_') >= 0 || /^0[bB]/.test(tok)) {
                            const t2 = tok.replace(/_/g, '');
                            tok = /^0[bB]/.test(t2) ? String(parseInt(t2.slice(2), 2)) : t2;
                        }
                        out += tok; i += m[0].length; continue;
                    }
                }
                out += c; i++;
            }
            return out;
        }

        function preprocessLuau(src) {
            src = expandIfExpressions(stripLuauTypes(expandLuauLiterals(src)));
            const segs = expandCompoundAcrossStrings(splitLuaSegments(src));
            expandGenericFor(segs);
            return expandContinue(segs.map(s => s.text).join(''));
        }

        // Shared by Play mode and plugins. Plugin scripts use integer values as instance names.
        function pushJsAsLua(L, value, preserveIntegers = false) {
            const { lua } = window.fengari;
            if (value == null) return lua.lua_pushnil(L);
            if (typeof value === 'string') return lua.lua_pushstring(L, value);
            if (typeof value === 'boolean') return lua.lua_pushboolean(L, value);
            if (typeof value === 'number') {
                if (!Number.isFinite(value)) return lua.lua_pushnil(L);
                if (preserveIntegers && value === (value | 0)) return lua.lua_pushinteger(L, value);
                return lua.lua_pushnumber(L, value);
            }
            if (!lua.lua_checkstack(L, 3)) throw new Error('Lua stack overflow');
            if (Array.isArray(value)) {
                lua.lua_createtable(L, value.length, 0);
                for (let i = 0; i < value.length; i++) {
                    pushJsAsLua(L, value[i], preserveIntegers);
                    lua.lua_rawseti(L, -2, i + 1);
                }
            } else {
                lua.lua_newtable(L);
                for (const key of Object.keys(value)) {
                    lua.lua_pushstring(L, key);
                    pushJsAsLua(L, value[key], preserveIntegers);
                    lua.lua_rawset(L, -3);
                }
            }
        }

        // luaL_loadstring/luaL_loadbuffer work with byte buffers
        function loadLuaChunk(L, code, chunkname) {
            const { lauxlib, to_luastring } = window.fengari;
            const buf = to_luastring(preprocessLuau(code));
            return lauxlib.luaL_loadbuffer(L, buf, buf.length, to_luastring(chunkname));
        }

        function doLuaString(L, code, chunkname) {
            const { lua } = window.fengari;
            const status = loadLuaChunk(L, code, chunkname || 'chunk');
            if (status !== lua.LUA_OK) return status;
            return lua.lua_pcall(L, 0, 0, 0);
        }

        // Safely fetches the error text from the top of the Lua stack.
        function luaErrToString(L) {
            const { lua, lauxlib } = window.fengari;
            try {
                const s = lua.lua_tojsstring(L, -1);
                if (s !== null && s !== undefined) return s;
            } catch (e) { emuWarn('swallow:luaErrToString:9882', 'luaErrToString: ' + _errText(e) + ' (falling back to luaL_tolstring below)'); }
            try {
                lauxlib.luaL_tolstring(L, -1, null);
                const s2 = lua.lua_tojsstring(L, -1);
                lua.lua_pop(L, 1);
                if (s2 !== null && s2 !== undefined) return s2;
            } catch (e) { emuWarn('swallow:luaErrToString:9888', 'luaErrToString: ' + _errText(e) + ' (last resort — just not a string)'); }
            return '(error of a non-string type)';
        }

        // luaL_traceback — the same call stack that Roblox Studio shows
        function luaGetTraceback(co) {
            const { lua, lauxlib } = window.fengari;
            try {
                lauxlib.luaL_traceback(co, co, null, 1);
                const s = lua.lua_tojsstring(co, -1);
                lua.lua_pop(co, 1);
                return s;
            } catch (e) {
                return null;
            }
        }

        function resumeLuaCoroutine(co, name, nargs) {
            const { lua } = window.fengari;
            const status = lua.lua_resume(co, null, nargs);
            if (status === lua.LUA_YIELD) return; // went into wait(), already in luaWaits
            if (status !== lua.LUA_OK) {
                const msg = luaErrToString(co);
                logLuaOutput('error', msg, name, luaGetTraceback(co), luaScriptSideByCo.get(co));
            }
        }

        // The full path to the object (A.B.C.ScriptName) — the map is full of DIFFERENT
        function luaFullPathOf(ref) {
            const parts = [];
            let cur = ref, guard = 0;
            while (cur !== undefined && cur !== -1 && guard++ < 50) {
                const inst = luaByRef[cur];
                if (!inst) break;
                parts.unshift(inst.name);
                cur = luaParentByRef[cur];
            }
            return parts.length ? parts.join('.') : (luaByRef[ref] ? luaByRef[ref].name : ('ref' + ref));
        }

        function runLuaScript(scr, L) {
            const { lua } = window.fengari;
            const path = luaFullPathOf(scr.ref);
            // function(script) ... end — turns `script` into an upvalue of a SPECIFIC
            const wrapped = 'return function(script)\n' + scr.source + '\nend';
            let status = loadLuaChunk(L, wrapped, path);
            if (status !== lua.LUA_OK) {
                logLuaOutput('error', t('lua_compile_error') + luaErrToString(L), path, null, scr.cls);
                lua.lua_pop(L, 1);
                return;
            }
            status = lua.lua_pcall(L, 0, 1, 0);
            if (status !== lua.LUA_OK) {
                logLuaOutput('error', luaErrToString(L), path, null, scr.cls);
                lua.lua_pop(L, 1);
                return;
            }
            const co = lua.lua_newthread(L);     // pushed onto the L stack, co is returned
            lua.lua_pushvalue(L, -2);            // a copy of the function under the freshly created thread
            lua.lua_xmove(L, co, 1);             // move the function onto the co stack
            lua.lua_getglobal(co, '__wrap');
            lua.lua_pushnumber(co, scr.ref);
            lua.lua_call(co, 1, 1);              // co: [function, script instance]
            lua.lua_pop(L, 2);                   // remove the function and the thread itself from the L stack
            // (the thread lives as long as the JS reference co lives — see luaWaits/resuming;
            // Lua garbage collection in fengari is tied to the JS GC)
            luaScriptNameByCo.set(co, path);
            luaScriptSideByCo.set(co, scr.cls);
            resumeLuaCoroutine(co, path, 1);
        }

        // Clones the StarterGui subtree into a specific client's PlayerGui —
        function cloneStarterGuiIntoPlayerGui(playerGuiRef) {
            const starterGuiRef = luaFindServiceRef('StarterGui');
            const refMap = {};
            if (starterGuiRef === -1) return refMap;

            function cloneNode(origRef, newParentRef) {
                const origInfo = luaByRef[origRef];
                if (!origInfo) return;
                const newRef = luaCreateVirtualInstance(origInfo.cls);
                luaByRef[newRef].name = origInfo.name;
                luaSetParent(newRef, newParentRef);
                refMap[origRef] = newRef;
                // the copy knows its original: require(copy-ModuleScript) finds the source through it (see __compile_module)
                luaCloneOrigin[newRef] = luaCloneOrigin[origRef] !== undefined ? luaCloneOrigin[origRef] : origRef; _cloneStreamForce = true;
                luaCloneSource[newRef] = origRef;
                if (guiPropsByRef[origRef]) {
                    guiPropsByRef[newRef] = Object.assign({}, guiPropsByRef[origRef], { cls: origInfo.cls, ref: newRef, parent: newParentRef });
                }
                for (const childRef of (luaChildrenByRef[origRef] || [])) {
                    if (childRef !== newRef) cloneNode(childRef, newRef);
                }
            }
            for (const childRef of (luaChildrenByRef[starterGuiRef] || []).slice()) {
                cloneNode(childRef, playerGuiRef);
            }
            return refMap;
        }

        // A synthetic PlayerModule — in real Roblox it is a closed
        const PLAYER_MODULE_SOURCE = [
            'local PlayerModule = {}',
            'local Controls = {}',
            'Controls.__index = Controls',
            'function Controls:Disable() __set_controls_enabled(false) end',
            'function Controls:Enable() __set_controls_enabled(true) end',
            'function PlayerModule:GetControls() return setmetatable({}, Controls) end',
            'return PlayerModule',
        ].join('\n');

        // Creates game.Players.LocalPlayer (virtual, like everything Play-only
        let luaCharacterRef = -1; // ref of the virtual "Model" representing player.Character (see __get_character_ref) — the very walking cube from Play, not a real Humanoid
        let luaPlayerRef = -1;    // ref of the single LocalPlayer (see bootstrapClientPlayer) — needed to pass it as the first argument of OnServerEvent (see processRemoteQueue)
        let luaHumanoidRootPartRef = -1; // ref of the virtual HumanoidRootPart — physicsBodies[this ref] === charBody (see bootstrapClientPlayer)
        let luaHumanoidRef = -1;         // ref of the virtual Humanoid — WalkSpeed/JumpPower are really applied (see luaSetGenericProp)

        function bootstrapClientPlayer() {
            let playersRef = luaFindServiceRef('Players');
            if (playersRef === -1) playersRef = luaCreateVirtualInstance('Players');
            const playerRef = luaCreateVirtualInstance('Player');
            luaByRef[playerRef].name = 'LocalPlayer';
            if (playerAccount) { luaPlayerRef = playerRef; _applyPlayerAccountToLua(); }
            luaSetParent(playerRef, playersRef);
            // As in Roblox: on join the player is put into the AutoAssignable team with the fewest players (the player is alone —
            // the first in file order). Without this player.Team == nil and scripts (TDM, Scoring, TeamCollisionFiltering)
            // treat the player as neutral.
            const _autoTeams = Object.keys(luaTeamInfo).map(Number).filter(r => luaTeamInfo[r].auto);
            luaPlayerTeam = _autoTeams.length ? _autoTeams[0] : -1;

            luaCharacterRef = luaCreateVirtualInstance('Model');
            luaByRef[luaCharacterRef].name = 'LocalCharacter';
            luaSetParent(luaCharacterRef, luaWorkspaceRef());

            luaHumanoidRootPartRef = luaCreateVirtualInstance('Part');
            luaByRef[luaHumanoidRootPartRef].name = 'HumanoidRootPart';
            luaSetParent(luaHumanoidRootPartRef, luaCharacterRef);
            // This way the Position/CFrame getters and setters (luaPositionOfRef/
            // luaSetPositionOfRef/applyCFrameValue) start working by
            // themselves — they already know physicsBodies[ref], no separate code
            // is needed: reading/writing this ref's CFrame directly moves
            // charBody, i.e. it really teleports the player.
            if (charBody) { physicsBodies[luaHumanoidRootPartRef] = charBody; charBody.__ref = luaHumanoidRootPartRef; }
            touchingTriggers = new Set();

            luaHumanoidRef = luaCreateVirtualInstance('Humanoid');
            luaByRef[luaHumanoidRef].name = 'Humanoid';
            luaSetParent(luaHumanoidRef, luaCharacterRef);
            virtualInstanceProps[luaHumanoidRef].WalkSpeed = charWalkSpeed;
            virtualInstanceProps[luaHumanoidRef].JumpPower = charJumpPower;
            virtualInstanceProps[luaHumanoidRef].Health = 100;
            luaCharDead = false;
            virtualInstanceProps[luaHumanoidRef].MaxHealth = 100;
            virtualInstanceProps[luaHumanoidRef].JumpHeight = 7.2;
            virtualInstanceProps[luaHumanoidRef].HipHeight = 1.35; // R15 (characterR15.rbxm)
            virtualInstanceProps[luaHumanoidRef].AutoJumpEnabled = true;

            const playerGuiRef = luaCreateVirtualInstance('PlayerGui');
            luaSetParent(playerGuiRef, playerRef);
            const backpackRef = luaCreateVirtualInstance('Backpack'); // exists for API completeness; not rendered
            luaSetParent(backpackRef, playerRef);
            // As in Roblox: when the player appears everything from StarterPack is copied into the Backpack. Previously the Backpack stayed empty, and the
            // custom inventory/hotbar (InventoryController: slots are built from the Backpack) didn't get a single tool.
            const starterPackRef = Object.keys(luaByRef).map(Number).find(r => luaByRef[r] && luaByRef[r].cls === 'StarterPack' && luaParentByRef[r] === -1);
            if (starterPackRef !== undefined) {
                for (const childRef of (luaChildrenByRef[starterPackRef] || []).slice()) {
                    try { luaSetParent(luaCloneRef(childRef), backpackRef); }
                    catch (e) { console.warn('StarterPack -> Backpack:', e); }
                }
            }

            const playerScriptsRef = luaCreateVirtualInstance('PlayerScripts');
            luaSetParent(playerScriptsRef, playerRef);
            const playerModuleRef = luaCreateVirtualInstance('ModuleScript');
            luaByRef[playerModuleRef].name = 'PlayerModule';
            luaSetParent(playerModuleRef, playerScriptsRef);
            luaModuleSourceByRef[playerModuleRef] = PLAYER_MODULE_SOURCE;
            luaModuleNameByRef[playerModuleRef] = 'PlayerModule';

            const refMap = cloneStarterGuiIntoPlayerGui(playerGuiRef);
            return { playerRef, playerGuiRef, refMap };
        }

        async function startLuaScripts() {
            luaOutputLines = [];
            renderLuaOutput();
            try { await startLuaScriptsInner(); }
            catch (e) {
                logLuaOutput('error', t('lua_run_aborted') + (e && e.message ? e.message : String(e)));
                console.error('[Lua] startLuaScripts:', e);
            }
        }

        async function startLuaScriptsInner() {
            luaLogSessionId = 'play_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
            const r = await api('GET', '/api/scripts');
            if (!isPlaying) return;
            if (!r || !r.ok) { logLuaOutput('error', t('lua_scripts_no_reply')); return; }
            if (!r.scripts || !r.scripts.length) { logLuaOutput('warn', t('lua_no_scripts')); return; }

            logLuaOutput('info', 'script.js build: ' + BUILD_LABEL);
            checkBuildConsistency(); // starting Play clears Output — we show the file version check here too
            if (!await ensureFengariLoaded()) {
                logLuaOutput('error', t('lua_fengari_fail'));
                notify(t('lua_vm_fail_notify'), 'err');
                return;
            }
            if (!isPlaying) return; // Play could have been stopped while fengari was loading

            // The raw hierarchy index for script.Parent/GetChildren — from
            // /api/all_instances (the whole file, without the Explorer tree filters).
            const allR = await api('GET', '/api/all_instances');
            luaByRef = {}; luaByRefVer++;
            luaParentByRef = {};
            luaChildrenByRef = {};
            luaInitValues = [];
            luaInitProps = [];
            resetBeams();
            luaPartXform = {};
            _vbReset();
            luaAttCF = {};
            luaRefProps = {};
            luaWelds = [];
            luaCloneOrigin = {};
            luaCloneSource = {};
            luaFileAttrs = {}; luaFileTags = {}; luaTeamInfo = {}; luaPlayerTeam = -1; luaFilePivots = {};
            if (window._emuWarned) window._emuWarned.clear();
            luaCollGroups = {}; luaNextGroupBit = 4; luaGroupCollide = {}; luaPartGroup = {};
            playCamDist = THIRD_PERSON_DIST;
            if (allR && allR.ok && allR.instances) {
                for (const inst of allR.instances) {
                    luaByRef[inst.ref] = { cls: inst.cls, name: inst.name }; luaByRefVer++;
                    luaParentByRef[inst.ref] = inst.parent;
                    if (inst.attrs) luaFileAttrs[inst.ref] = inst.attrs;
                    if (inst.tags) luaFileTags[inst.ref] = inst.tags;
                    if (inst.pivot) luaFilePivots[inst.ref] = inst.pivot;
                    if (inst.gprops) luaGenericPropsByRef[inst.ref] = Object.assign({}, inst.gprops);   // Tool.TextureId/ToolTip/... from the file
                    if (inst.cls === 'Team') luaTeamInfo[inst.ref] = { color: inst.teamColor, auto: inst.autoAssignable !== false };
                    if (inst.att) luaAttCF[inst.ref] = inst.att;
                    if (inst.refs) luaRefProps[inst.ref] = inst.refs;
                    // Properties of classes that Lua didn't have before (Audio API, Beam, post effects, Atmosphere, constraints)
                    if (inst.cls === 'Beam') { luaBeamRefs.add(inst.ref); if (inst.beamColor) luaBeamColor[inst.ref] = inst.beamColor; if (typeof inst.beamTransparency === 'number') luaBeamTransp[inst.ref] = inst.beamTransparency; }
                    if (inst.tprops) {
                        for (const [pn, pv] of Object.entries(inst.tprops)) {
                            if (pv[0] === 'ref') (luaRefProps[inst.ref] = luaRefProps[inst.ref] || {})[pn] = pv[1];
                            else luaInitProps.push({ ref: inst.ref, name: pn, kind: pv[0], a: pv[1], b: pv[2], c: pv[3] });
                        }
                    }
                    // An AudioPlayer already lying IN THE FILE: the same <audio> as for Sound (Asset/Volume/Looping/PlaybackSpeed)
                    if (inst.cls === 'AudioPlayer' && inst.gprops && inst.gprops.AssetId) {
                        const a = getOrCreateSoundEl(inst.ref);
                        const url = rbxAssetIdToProxyUrl(inst.gprops.AssetId);
                        if (url) a.src = url;
                        if (typeof inst.gprops.Volume === 'number') a.volume = Math.max(0, Math.min(1, inst.gprops.Volume));
                        if (inst.gprops.Looping) a.loop = true;
                        if (typeof inst.gprops.PlaybackSpeed === 'number' && inst.gprops.PlaybackSpeed !== 1) {
                            _soundBaseSpeed[inst.ref] = inst.gprops.PlaybackSpeed;
                            _applySoundRate(inst.ref);
                        }
                    }
                    // ValueBase.Value set in the file itself (IntValue = 10, CFrameValue, ...)
                    if (inst.value !== undefined && inst.value !== null) {
                        if (typeof inst.value === 'object') luaInitValues.push({ ref: inst.ref, value: inst.value });
                        else (luaGenericPropsByRef[inst.ref] = luaGenericPropsByRef[inst.ref] || {}).Value = inst.value;
                    }
                    // A Sound already lying IN THE FILE (not an Instance.new(...) from
                    if (inst.cls === 'Sound' && inst.soundId) {
                        const a = getOrCreateSoundEl(inst.ref);
                        const url = rbxAssetIdToProxyUrl(inst.soundId);
                        if (url) a.src = url;
                        (luaGenericPropsByRef[inst.ref] = luaGenericPropsByRef[inst.ref] || {}).SoundId = inst.soundId;
                        if (typeof inst.volume === 'number') a.volume = Math.max(0, Math.min(1, inst.volume));
                        if (inst.looped) a.loop = true;
                        // PlaybackSpeed set DIRECTLY in the file (see
                        if (typeof inst.playbackSpeed === 'number') _soundBaseSpeed[inst.ref] = inst.playbackSpeed;
                        if (typeof inst.pitchOctave === 'number') _soundPitchOctave[inst.ref] = inst.pitchOctave;
                        _applySoundRate(inst.ref);
                    }
                }
                for (const inst of allR.instances) {
                    if (inst.parent !== undefined && inst.parent !== -1) {
                        (luaChildrenByRef[inst.parent] = luaChildrenByRef[inst.parent] || []).push(inst.ref);
                    }
                }
            } else {
                logLuaOutput('warn', t('lua_instances_no_reply'));
            }
            if (!isPlaying) return; // Play could have been stopped while the request was in flight

            // The GUI tree (for cloning StarterGui->PlayerGui and for
            const guiR = await api('GET', '/api/gui_tree');
            guiPropsByRef = {};
            guiChildrenByRef = {};
            if (guiR && guiR.ok && guiR.elements) {
                for (const item of guiR.elements) guiPropsByRef[item.ref] = item;
            }

            const { lua, lauxlib, lualib } = window.fengari;
            luaServerL = lauxlib.luaL_newstate();
            lualib.luaL_openlibs(luaServerL);
            installLuaBridge(luaServerL);
            luaClientL = lauxlib.luaL_newstate();
            lualib.luaL_openlibs(luaClientL);
            installLuaBridge(luaClientL);

            for (const [L, label] of [[luaServerL, 'server'], [luaClientL, 'client']]) {
                // base for subscription ids: the client VM has its own range (see __nextConnId in the prelude)
                lua.lua_pushnumber(L, L === luaClientL ? 1000000 : 0);
                lua.lua_setglobal(L, '__CONN_BASE');
                // game.PlaceId/GameId/CreatorId: from the place opened via «Open from Roblox»; for a file/unpublished place — 0, as in Studio
                const _o = window._rbxOrigin || {};
                lua.lua_pushnumber(L, Number(_o.placeId) || 0); lua.lua_setglobal(L, '__PLACE_ID');
                lua.lua_pushnumber(L, Number(_o.universeId) || 0); lua.lua_setglobal(L, '__GAME_ID');
                lua.lua_pushnumber(L, (_o.placeId && playerAccount ? Number(playerAccount.userId) : 0) || 0); lua.lua_setglobal(L, '__CREATOR_ID');
                const preludeStatus = doLuaString(L, LUA_PRELUDE, 'prelude');
                if (preludeStatus !== lua.LUA_OK) {
                    logLuaOutput('error', 'Lua prelude (' + label + '): ' + luaErrToString(L));
                    luaServerL = null; luaClientL = null;
                    return;
                }
                if (luaInitValues.length) {
                    const ivCode = luaInitValues.map(iv =>
                        '__init_value(' + iv.ref + ',"' + iv.value.k + '",' + iv.value.v.join(',') + ')').join('\n');
                    const ivStatus = doLuaString(L, ivCode, 'initvalues');
                    if (ivStatus !== lua.LUA_OK) logLuaOutput('warn', 'initvalues (' + label + '): ' + luaErrToString(L));
                }
                if (luaInitProps.length) {
                    const ipCode = luaInitProps.map(ip =>
                        '__init_prop(' + ip.ref + ',' + JSON.stringify(ip.name) + ',"' + ip.kind + '",' + ip.a + ',' + ip.b + ',' + ip.c + ')').join('\n');
                    const ipStatus = doLuaString(L, ipCode, 'initprops');
                    if (ipStatus !== lua.LUA_OK) logLuaOutput('warn', 'initprops (' + label + '): ' + luaErrToString(L));
                }
            }

            // ModuleScript sources by ref — require() looks here (see
            luaScriptsByRef = {};
            luaStartedClonedScripts = new Set(); luaAncestryRefs = new Set(); luaJointC = {};
            for (const scr of r.scripts) luaScriptsByRef[scr.ref] = scr;
            luaModuleSourceByRef = {};
            luaModuleNameByRef = {};
            for (const scr of r.scripts) {
                if (scr.cls !== 'ModuleScript') continue;
                luaModuleSourceByRef[scr.ref] = scr.source;
                luaModuleNameByRef[scr.ref] = scr.name;
            }

            luaWaits = [];
            luaSignalWaits = [];
            luaResetSignals();

            // A Script with RunContext=Client (2) is a client one: it runs together with LocalScripts (it needs Players.LocalPlayer).
            // Scripts from StarterCharacterScripts run AFTER the character is created, as its children (script.Parent = Character).
            const _isClientScript = (scr) => scr.cls === 'LocalScript' || (scr.cls === 'Script' && scr.runContext === 2);
            const _underCharacterScripts = (ref) => {
                let cur = luaParentByRef[ref], g = 0;
                while (cur !== undefined && cur !== -1 && g++ < 50) {
                    const ii = luaByRef[cur];
                    if (ii && ii.name === 'StarterCharacterScripts') return true;
                    cur = luaParentByRef[cur];
                }
                return false;
            };

            // Server scripts (Script) run as is — once each,
            // "on the server", they see the real (unfiltered) map.
            // In Roblox scripts in ServerStorage don't run at all (it is a storage of templates). The emulator ran those too, because of which
            // an enemy template (EnemyTemplates/ЖИЛЕЦ) lived its own life in parallel with the real one: double AI, extra attacks and jump scares.
            // Template clones in Workspace still run (luaStartClonedScripts), so spawners work as before.
            const _inServerStorage = (ref) => {
                let cur = ref, g = 0;
                while (cur !== undefined && cur !== -1 && g++ < 200) {
                    const ii = luaByRef[cur];
                    if (ii && luaParentByRef[cur] === -1) return ii.cls === 'ServerStorage' || ii.cls === 'StarterPack';
                    cur = luaParentByRef[cur];
                }
                return false;
            };
            for (const scr of r.scripts) {
                if (scr.cls !== 'Script' || _isClientScript(scr) || _underCharacterScripts(scr.ref) || _inServerStorage(scr.ref)) continue;
                try { runLuaScript(scr, luaServerL); }
                catch (e) { logLuaOutput('error', scr.name + ': ' + e.message, scr.name, null, scr.cls); }
            }

            // Client: first bootstrapClientPlayer() clones StarterGui
            let refMap = {};
            try {
                const bootResult = bootstrapClientPlayer();
                refMap = bootResult.refMap;
                luaPlayerRef = bootResult.playerRef;
            } catch (e) {
                // Previously an exception here (uncaught) aborted the WHOLE function —
                logLuaOutput('error', 'bootstrapClientPlayer crashed: ' + e.message + ' — LocalScripts and GUI are not started');
            }
            // The GUI must exist in the DOM BEFORE LocalScripts start (in Roblox PlayerGui is already assembled): otherwise AbsoluteSize/
            // AbsolutePosition at start = 0 and the hotbar (hotBar.Grid.CellSize = AbsoluteSize.Y) collapsed the cells to zero.
            // After the scripts start, the overlay is redrawn from scratch (renderGuiOverlayFromClient below) with their edits.
            try { renderGuiOverlayFromClient(); } catch (e) { console.warn('early GUI render:', e); }
            for (const scr of r.scripts) {
                if (!_isClientScript(scr) || _underCharacterScripts(scr.ref) || _inServerStorage(scr.ref)) continue;
                const clonedRef = refMap[scr.ref];
                const runAs = Object.assign({}, scr, { cls: 'LocalScript' }, clonedRef !== undefined ? { ref: clonedRef } : {});
                try { runLuaScript(runAs, luaClientL); }
                catch (e) { logLuaOutput('error', scr.name + ': ' + e.message, scr.name, null, 'LocalScript'); }
            }

            // The player «joined»: server scripts have already subscribed to Players.PlayerAdded — we notify them (previously the event
            // never arrived, and Blaster's Gameplay scripts never saw the player). Then, if the scripts haven't turned off
            // Players.CharacterAutoLoads, the first character is spawned (CharacterAdded); otherwise LoadCharacter() will create it.
            setTimeout(() => {
                if (!isPlaying || luaPlayerRef === -1) return;
                const playersRef = luaFindServiceRef('Players');
                fireLuaSignal(playersRef, 'PlayerAdded', [{ __instanceRef: luaPlayerRef }]);
                const auto = (luaGenericPropsByRef[playersRef] || {}).CharacterAutoLoads;
                if (auto !== false) setTimeout(() => {
                    if (isPlaying) fireLuaSignal(luaPlayerRef, 'CharacterAdded', [{ __instanceRef: luaCharacterRef }]);
                }, 0);
            }, 0);

            // StarterCharacterScripts: a copy of the script becomes a child of the Character (in Roblox they are cloned into every
            // character), so script.Parent.Humanoid etc. are found.
            if (luaCharacterRef !== -1) {
                for (const scr of r.scripts) {
                    if ((scr.cls !== 'Script' && scr.cls !== 'LocalScript') || !_underCharacterScripts(scr.ref)) continue;
                    const client = _isClientScript(scr);
                    const sref = luaCreateVirtualInstance(client ? 'LocalScript' : 'Script');
                    luaByRef[sref].name = scr.name;
                    luaSetParent(sref, luaCharacterRef);
                    const side = client ? 'LocalScript' : 'Script';
                    try { runLuaScript(Object.assign({}, scr, { ref: sref, cls: side }), client ? luaClientL : luaServerL); }
                    catch (e) { logLuaOutput('error', scr.name + ': ' + e.message, scr.name, null, side); }
                }
            }

            renderGuiOverlayFromClient();
            buildSurfaceGuis();
        }

        function stopLuaScripts() {
            luaServerL = null; // JS references released — both VMs and all their coroutines
            luaClientL = null; // become available for garbage collection by the JS engine
            luaWaits = [];
            luaSignalWaits = [];
            // we do NOT clear luaOutputLines: Output stays after Play stops (cleared at the next launch or with the 🗑 button)
            luaByRef = {}; luaByRefVer++;
            luaParentByRef = {};
            luaChildrenByRef = {};
            virtualInstanceProps = {};
            luaGenericPropsByRef = {};
            luaCharacterRef = -1;
            luaPlayerRef = -1;
            luaScriptsByRef = {};
            luaStartedClonedScripts = new Set(); luaAncestryRefs = new Set(); luaJointC = {};
            luaControlsDisabled = false;
            luaReleaseAllKeys();
            luaHollowUnions.clear(); luaGhostedUnions.clear();
            luaNextVirtualRef = -1000;
            luaResetSignals();
            renderLuaOutput();
            clearGuiOverlay();
            // Previously the sound wasn't touched at all on Stop — the real
            for (const a of Object.values(soundElByRef)) {
                a.pause();
                a.currentTime = 0;
            }
            soundElByRef = {};
            // Otherwise PlaybackSpeed/Octave set by a script BEFORE Stop would silently
            for (const k in _soundBaseSpeed) delete _soundBaseSpeed[k];
            for (const k in _soundPitchOctave) delete _soundPitchOctave[k];
        }

        // ============ GUI (ScreenGui/Frame/TextLabel/TextButton/...
        let guiPropsByRef = {};    // ref -> {cls, parent, ...GUI_PROPS}
        let guiChildrenByRef = {}; // ref -> [childRef, ...]
        let guiDomByRef = {};      // ref -> HTMLElement

        function color3ToCss(c, transparency) {
            if (!c || typeof c !== 'object') return '#ffffff';
            const r = Math.round((c.r ?? 1) * 255), g = Math.round((c.g ?? 1) * 255), b = Math.round((c.b ?? 1) * 255);
            const a = 1 - (typeof transparency === 'number' ? transparency : 0);
            return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
        }

        // UDim2 {x:{scale,offset}, y:{scale,offset}} -> CSS calc(), exactly like
        function udimToCssLength(u) {
            if (!u || typeof u !== 'object') return '0px';
            return 'calc(' + ((u.scale || 0) * 100) + '% + ' + (u.offset || 0) + 'px)';
        }

        // UICorner: Scale is computed from the SMALLER side of the element, and the radius is no
        // more than half the smaller side (Roblox). CSS percentages are computed
        // separately by width and height — which gave an ellipse: a «lens» slider,
        // oval fields and buttons. We recompute into pixels by the real size.
        function applyCornerRadius(el, udims) {
            const conv = (u, m) => {
                u = u || {};
                return Math.max(0, Math.min((u.scale || 0) * m + (u.offset || 0), m / 2)) + 'px';
            };
            if (udims.every(u => !u || !u.scale)) {
                el.style.borderRadius = udims.map(u => ((u && u.offset) || 0) + 'px').join(' ');
                return;
            }
            const upd = () => {
                const m = Math.min(el.clientWidth || el.offsetWidth, el.clientHeight || el.offsetHeight);
                if (!m) return;
                el.style.borderRadius = udims.map(u => conv(u, m)).join(' ');
            };
            upd();
            if (typeof ResizeObserver !== 'undefined') {
                if (el._cornerRO) el._cornerRO.disconnect();
                el._cornerRO = new ResizeObserver(upd);
                el._cornerRO.observe(el);
            }
        }

        // Applies UICorner/UIStroke to the DOM element of their PARENT.
        function applyGuiDecoration(parentEl, decoProps) {
            if (!parentEl || !decoProps) return;
            if (decoProps.cls === 'UIPadding') {
                const u = (d) => d ? ('calc(' + ((d.scale || 0) * 100) + '% + ' + (d.offset || 0) + 'px)') : '0px';
                parentEl.style.paddingLeft = u(decoProps.PaddingLeft);
                parentEl.style.paddingRight = u(decoProps.PaddingRight);
                parentEl.style.paddingTop = u(decoProps.PaddingTop);
                parentEl.style.paddingBottom = u(decoProps.PaddingBottom);
                return;
            }
            if (decoProps.cls === 'UICorner') {
                // Some files store one shared CornerRadius, some (in
                if (decoProps.TopLeftRadius || decoProps.TopRightRadius ||
                    decoProps.BottomLeftRadius || decoProps.BottomRightRadius) {
                    applyCornerRadius(parentEl, [decoProps.TopLeftRadius, decoProps.TopRightRadius,
                        decoProps.BottomRightRadius, decoProps.BottomLeftRadius]);
                } else {
                    const cr = decoProps.CornerRadius;
                    applyCornerRadius(parentEl, [cr, cr, cr, cr]);
                }
            } else if (decoProps.cls === 'UIStroke') {
                if (decoProps.Enabled === false) {
                    parentEl.style.boxShadow = '';
                    parentEl.style.textShadow = '';
                    return;
                }
                const thickness = (typeof decoProps.Thickness === 'number' ? decoProps.Thickness : 1);
                const col = color3ToCss(decoProps.Color, decoProps.Transparency);
                const isTextEl = parentEl.dataset.cls === 'TextLabel' || parentEl.dataset.cls === 'TextButton' || parentEl.dataset.cls === 'TextBox';
                const mode = decoProps.ApplyStrokeMode;   // 0 Contextual, 1 Border
                if (isTextEl && mode !== 1 && mode !== 'Border') {
                    // Contextual on text — an outline of the LETTERS (not the element's border): a text-shadow ring around the glyphs
                    const sh = [];
                    for (const r of (thickness > 1.5 ? [thickness, thickness / 2] : [thickness])) {
                        for (let i = 0; i < 12; i++) {
                            const a = i * Math.PI / 6;
                            sh.push((Math.cos(a) * r).toFixed(2) + 'px ' + (Math.sin(a) * r).toFixed(2) + 'px 0 ' + col);
                        }
                    }
                    parentEl.style.textShadow = sh.join(',');
                    parentEl.style.boxShadow = '';
                } else {
                    // BorderStrokePosition: 0 Outer (default — the stroke OUTSIDE, the slot doesn't shrink), 1 Center, 2 Inner
                    const pos = decoProps.BorderStrokePosition;
                    const inner = (pos === 2 || pos === 'Inner');
                    const center = (pos === 1 || pos === 'Center');
                    parentEl.style.boxShadow = center
                        ? '0 0 0 ' + (thickness / 2) + 'px ' + col + ', inset 0 0 0 ' + (thickness / 2) + 'px ' + col
                        : (inner ? 'inset ' : '') + '0 0 0 ' + thickness + 'px ' + col;
                }
            }
        }

        function udim2ToCssPos(pos) {
            const x = pos && pos.x ? pos.x : { scale: 0, offset: 0 };
            const y = pos && pos.y ? pos.y : { scale: 0, offset: 0 };
            return {
                left: 'calc(' + ((x.scale || 0) * 100) + '% + ' + (x.offset || 0) + 'px)',
                top: 'calc(' + ((y.scale || 0) * 100) + '% + ' + (y.offset || 0) + 'px)',
            };
        }

        function udim2ToCssSize(size) {
            const x = size && size.x ? size.x : { scale: 1, offset: 0 };
            const y = size && size.y ? size.y : { scale: 1, offset: 0 };
            return {
                width: 'calc(' + ((x.scale || 0) * 100) + '% + ' + (x.offset || 0) + 'px)',
                height: 'calc(' + ((y.scale || 0) * 100) + '% + ' + (y.offset || 0) + 'px)',
            };
        }

        // In Roblox Frame/TextLabel/ImageLabel do NOT intercept input while Active=false
        // (and aren't under the cursor with InputBegan/MouseEnter etc. connected); they intercept
        // only buttons, TextBox and ScrollingFrame. Previously any Frame got pointer-events:auto,
        // and a fullscreen transparent Frame (a dimmer) blocked camera rotation and clicks on the world.
        const guiClassSet = new Set(['ScreenGui','Frame','TextLabel','TextButton','TextBox','ImageLabel','ImageButton','ScrollingFrame','ViewportFrame','CanvasGroup','BillboardGui','SurfaceGui']);
        const luaGuiInputRefs = new Set(); // refs of GUI objects whose script is subscribed to mouse/touch
        const _GUI_SINK_CLASSES = new Set(['TextButton', 'ImageButton', 'TextBox', 'ScrollingFrame']);
        function guiApplyPointer(el, props) {
            const ref = Number(el.dataset.ref);
            const interactive = _GUI_SINK_CLASSES.has(props.cls) || props.Active === true || luaGuiInputRefs.has(ref);
            el.style.pointerEvents = interactive ? 'auto' : 'none';
        }
        // UIScale — a child modifier: scales the PARENT together with all its content (including pixel offsets).
        // It wasn't supported at all before, so the GuiScale script (Blaster) changed Scale for nothing and the UI on a small
        // screen stayed at full size.
        function guiUIScaleOf(ref) {
            for (const k of (guiChildrenByRef[ref] || [])) {
                const cp = guiPropsByRef[k];
                if (cp && cp.cls === 'UIScale') {
                    const sc = Number(cp.Scale);
                    return (Number.isFinite(sc) && sc > 0) ? sc : 1;
                }
            }
            return 1;
        }
        function applyGuiElementStyle(el, props) {
            const cls = props.cls;
            const pos = udim2ToCssPos(props.Position);
            const size = udim2ToCssSize(props.Size);
            el.style.left = pos.left;
            el.style.top = pos.top;
            el.style.width = size.width;
            el.style.height = size.height;
            {
                // AutomaticSize: for a text element the size follows its text (Size is the minimum); without it a button
                // with Size (0,0,1,0) + AutomaticSize.X was 0 px wide and the whole row piled up in one point
                const as = props.AutomaticSize;
                const autoX = as === 'X' || as === 'XY' || as === 1 || as === 3;
                const autoY = as === 'Y' || as === 'XY' || as === 2 || as === 3;
                const textEl = cls === 'TextLabel' || cls === 'TextButton' || cls === 'TextBox';
                el.style.minWidth = (textEl && autoX) ? size.width : '';
                el.style.minHeight = (textEl && autoY) ? size.height : '';
                if (textEl && autoX) el.style.width = 'max-content';
                if (textEl && autoY) el.style.height = 'max-content';
            }
            // A Roblox file stores instances grouped BY CLASS
            const isInteractiveCls = props.cls === 'TextButton' || props.cls === 'ImageButton' || props.cls === 'TextBox';
            el.style.zIndex = String((props.ZIndex || 1) * 10 + (isInteractiveCls ? 5 : 0));
            // AnchorPoint — wasn't read at all before:
            const ap = props.AnchorPoint;
            el.style.transform = ap ? `translate(${-(ap.x || 0) * 100}%, ${-(ap.y || 0) * 100}%)` : '';
            el.style.transformOrigin = '';
            const uiScale = guiUIScaleOf(Number(el.dataset.ref));
            if (uiScale !== 1) {
                if (cls === 'ScreenGui' || cls === 'BillboardGui') {
                    // The virtual screen becomes 1/s times larger and is scaled back: percentages (Scale) still
                    // cover the whole screen, while pixels (Offset) and sizes inside are multiplied by s.
                    el.style.width = 'calc(100% / ' + uiScale + ')';
                    el.style.height = 'calc(100% / ' + uiScale + ')';
                    el.style.transform = 'scale(' + uiScale + ')';
                    el.style.transformOrigin = '0 0';
                } else {
                    // An ordinary GuiObject scales around its anchor point (AnchorPoint), as in Roblox
                    el.style.transform += ' scale(' + uiScale + ')';
                    el.style.transformOrigin = ((ap && ap.x || 0) * 100) + '% ' + ((ap && ap.y || 0) * 100) + '%';
                }
            }
            // ScreenGui/BillboardGui are controlled by the Enabled property (not
            if (cls === 'BillboardGui') {
                // A BillboardGui's position and size are set every frame by updateBillboardGuis (it also enables display). If the
                // element were shown right here, the browser would manage to render a «raw» frame with foreign coordinates/size.
                el.style.display = (props.Enabled === false) ? 'none' : (el.style.display === 'flex' ? 'flex' : 'none');
            } else if (cls === 'ScreenGui') {
                el.style.display = (props.Enabled === false) ? 'none' : 'flex';
            } else {
                el.style.display = (props.Visible === false) ? 'none' : 'flex';
            }

            // ClipsDescendants exists on any GuiObject (CanvasGroup always clips); by default descendants are NOT clipped.
            // The value is set every time, so turning the flag off from Lua also removes clipping.
            el.style.overflow = (props.ClipsDescendants || cls === 'CanvasGroup') ? 'hidden' : 'visible';
            // CanvasGroup.GroupTransparency — the transparency of the WHOLE group at once (CSS opacity groups the content just so)
            el.style.opacity = cls === 'CanvasGroup' ? String(1 - Math.max(0, Math.min(1, Number(props.GroupTransparency) || 0))) : '';
            if (cls === 'Frame' || cls === 'ScrollingFrame' || cls === 'CanvasGroup') {
                el.style.background = color3ToCss(props.BackgroundColor3, props.BackgroundTransparency);
                // BorderSizePixel = 0 (a common case: a dimming Frame) used to turn
                // into 1 because of `|| 1` and drew a border around the screen — we check for null/undefined.
                const bsp = (props.BorderSizePixel === undefined || props.BorderSizePixel === null) ? 1 : Number(props.BorderSizePixel);
                el.style.border = bsp > 0
                    // Roblox's default BorderColor3 is (27, 42, 53), not white
                    ? bsp + 'px solid ' + color3ToCss(props.BorderColor3 || { r: 27 / 255, g: 42 / 255, b: 53 / 255 })
                    : 'none';
                if (props.BackgroundTransparency >= 1) el.style.background = 'transparent';
                if (cls === 'ScrollingFrame') {
                    // ScrollingFrame used to be rendered 1-to-1 like an ordinary
                    // ScrollingDirection X (a row of tabs/targets with AutomaticCanvasSize.X) scrolls sideways, Y (the default here) — up/down
                    const sd = props.ScrollingDirection;
                    const sdX = sd === 'X' || sd === 'XY' || sd === 1 || sd === 4;
                    const sdY = sd === undefined || sd === null || sd === 'Y' || sd === 'XY' || sd === 2 || sd === 4;
                    el.style.overflowX = sdX ? 'auto' : 'hidden';
                    el.style.overflowY = sdY ? 'auto' : 'hidden';
                    el.style.webkitOverflowScrolling = 'touch';
                }
            } else if (cls === 'TextLabel' || cls === 'TextButton' || cls === 'TextBox') {
                el.style.background = (props.BackgroundTransparency >= 1)
                    ? 'transparent' : color3ToCss(props.BackgroundColor3, props.BackgroundTransparency);
                el.style.color = color3ToCss(props.TextColor3, props.TextTransparency);
                el.style.fontSize = (props.TextSize || 14) + 'px';
                el.style.whiteSpace = props.TextWrapped === false ? 'nowrap' : 'pre-wrap';
                el.style.border = 'none';
                if (cls === 'TextBox') {
                    el.contentEditable = 'true';
                    el.style.cursor = 'text';
                    // IMPORTANT: applyGuiElementStyle is called not only on
                    // a Text change, but on EVERY UIListLayout pass (and on
                    // any other patch of the same container). If at that
                    // moment the field is being edited (focused), rewriting
                    // el.textContent resets the cursor to the start and erases
                    // characters not yet passed to Lua — from the player's point of view
                    // the field just "doesn't accept input". While the element is
                    // focused, we trust what has already been entered in the DOM.
                    if (document.activeElement !== el) {
                        _setElText(el, props.Text != null ? String(props.Text) : '');
                    }
                } else {
                    _setElText(el, props.Text != null ? String(props.Text) : '');
                }
                _fitScaledText(el, props);
            } else if (cls === 'ImageLabel' || cls === 'ImageButton') {
                el.style.background = color3ToCss(props.BackgroundColor3, props.BackgroundTransparency);
                if (cls === 'ImageButton') {
                    // a <button> has a 2px outset border by default (a «bevel» on hotbar slots) — we draw only BorderSizePixel
                    const bspB = (props.BorderSizePixel === undefined || props.BorderSizePixel === null) ? 1 : Number(props.BorderSizePixel);
                    el.style.border = bspB > 0 ? bspB + 'px solid ' + color3ToCss(props.BorderColor3) : 'none';
                }
                _setElText(el, '');
                // Image used to just be put into title (the tooltip
                // thumb=1: if without a Roblox login assetdelivery answers 401/403 — the server returns the asset's public thumbnail
                const _pu = rbxAssetIdToProxyUrl(props.Image);
                const proxyUrl = _pu ? _pu + '&thumb=1' : _pu;
                if (proxyUrl) {
                    el.style.backgroundImage = 'url(' + proxyUrl + ')';
                    // Fit — the closest to the default ScaleType.Stretch
                    el.style.backgroundSize = (props.ScaleType === 'Fit') ? 'contain' : 'cover';
                    el.style.backgroundPosition = 'center';
                    el.style.backgroundRepeat = 'no-repeat';
                    // background-image on its own gives no error event
                    const probe = new Image();
                    probe.onerror = () => {
                        logLuaOutput('warn', t('warn_image_failed', { name: props.Name || cls, src: proxyUrl }));
                    };
                    probe.src = proxyUrl;
                } else {
                    el.style.backgroundImage = '';
                }
                el.title = props.Image || '';
            }
            guiApplyPointer(el, props);
        }
        // a UIGridLayout cell re-applies size/position after any repaint of the element (otherwise Text/Color wiped out the layout)
        {
            const _ages = applyGuiElementStyle;
            applyGuiElementStyle = function (el, props) { _ages(el, props); if (el && el._gridCell) _applyGridCell(el); };
        }

        // A GUI element's text without wiping nested GUI elements: el.textContent = ... removes ALL children, while ImageLabel/TextLabel
        // in Roblox can have child elements (Druns_PP: ButtonText inside the ImageLabel Button — the «E»/«TAP» icon disappeared after the first repaint).
        function _setElText(el, text) {
            let first = null;
            for (const n of Array.from(el.childNodes)) {
                if (n.nodeType === 3) { if (first === null) first = n; else el.removeChild(n); }
            }
            if (text === '' || text == null) { if (first) el.removeChild(first); return; }
            if (first) { if (first.nodeValue !== text) first.nodeValue = text; }
            else el.insertBefore(document.createTextNode(text), el.firstChild);
        }
        function domInputTypeName(e, isMove) {
            if (e.touches !== undefined || (e.type && e.type.indexOf('touch') === 0)) return 'Touch';
            if (isMove) return 'MouseMovement';
            if (e.button === 2) return 'MouseButton2';
            if (e.button === 1) return 'MouseButton3';
            return 'MouseButton1';
        }
        // The game GUI scale (the overlay gets CSS zoom): on a phone the Play window is small, while the GUI is computed in «Roblox pixels».
        // All coordinates Lua sees (mouse/touch, AbsolutePosition/AbsoluteSize, ViewportSize) are in GUI units,
        // from the overlay's top-left corner (as in Roblox), not in screen pixels.
        // «UI auto»: a GUI drawn for a big screen (the TV desktop: 82×88 icons, a 44 px taskbar — all in «Roblox pixels»)
        // did not fit a ~360 px tall phone. Auto mode picks a scale so that the GUI height is at least
        // GUI_AUTO_REF_H (480): a 360 px screen -> 0.75×. Big screens stay at 1×. Until the user picks something, it is auto.
        const GUI_AUTO_REF_H = 480, GUI_AUTO_MIN = 0.6;
        // Auto is the ONLY mode (the manual UI 0.75×/1×/1.5×/2× buttons were removed: they also rescaled game inventories/HUD).
        let guiScale = 1, guiAuto = true;
        function _autoGuiScale() {
            const vp = document.getElementById('viewport');
            const h = (vp && vp.clientHeight) || window.innerHeight || GUI_AUTO_REF_H;
            return Math.max(GUI_AUTO_MIN, Math.min(1, Math.round(h / GUI_AUTO_REF_H * 20) / 20));
        }
        if (guiAuto) guiScale = _autoGuiScale();
        function _guiOverlayRect() {
            const ov = document.getElementById('gui-overlay');
            return ov ? ov.getBoundingClientRect() : { left: 0, top: 0 };
        }
        function _clientToGui(cx, cy) {
            const r = _guiOverlayRect();
            return [(cx - r.left) / guiScale, (cy - r.top) / guiScale];
        }
        // CSS zoom on the overlay: in Chromium >=128 the box stays equal to the parent, while in old WebViews (Android) it became
        // guiScale times larger and the bottom of the GUI (the hotbar, bottom anchor) went off-screen. We apply zoom and compare
        // the real size with the parent: if the overlay stuck out — shrink it by guiScale.
        function _applyGuiZoom(ov) {
            if (!ov) return;
            ov.style.zoom = String(guiScale);
            ov.style.width = ''; ov.style.height = ''; ov.style.right = ''; ov.style.bottom = '';
            const par = ov.parentElement;
            if (!par || guiScale === 1) return;
            const pr = par.getBoundingClientRect(), orr = ov.getBoundingClientRect();
            // both for guiScale > 1 (the box stuck out) and for < 1 (in old WebViews the box shrank and the GUI covered only part of the screen)
            if (pr.width > 0 && Math.abs(orr.width - pr.width) > pr.width * 0.02) {
                ov.style.right = 'auto'; ov.style.bottom = 'auto';
                ov.style.width = (pr.width / guiScale) + 'px';
                ov.style.height = (pr.height / guiScale) + 'px';
            }
            // The first fit is measured right after the zoom is set, when the layout of Play (the bars hiding, the viewport growing) may not be
            // final, and WebViews disagree on whether CSS zoom also scales an explicit width. So the fit is checked again once the layout has
            // settled and, if the overlay still doesn't cover the screen, the sizing that does is found by measuring.
            requestAnimationFrame(() => requestAnimationFrame(() => _verifyGuiFit(ov)));
            setTimeout(() => _verifyGuiFit(ov), 600);
        }
        let _guiFitLogged = '';
        function _guiFitBad(ov, par) {
            const pr = par.getBoundingClientRect(), orr = ov.getBoundingClientRect();
            return pr.width > 0 && pr.height > 0 && (Math.abs(orr.width - pr.width) > pr.width * 0.02 || Math.abs(orr.height - pr.height) > pr.height * 0.02);
        }
        function _verifyGuiFit(ov) {
            const par = ov && ov.parentElement;
            if (!par || !ov.classList.contains('active') || guiScale === 1 || !_guiFitBad(ov, par)) return;
            const pr = par.getBoundingClientRect();
            const before = ov.getBoundingClientRect();
            const tries = [['div', pr.width / guiScale, pr.height / guiScale], ['raw', pr.width, pr.height], ['mul', pr.width * guiScale, pr.height * guiScale], ['auto', 0, 0]];
            let chosen = 'none';
            for (const [mode, w, h] of tries) {
                if (mode === 'auto') { ov.style.width = ''; ov.style.height = ''; ov.style.right = ''; ov.style.bottom = ''; }
                else { ov.style.right = 'auto'; ov.style.bottom = 'auto'; ov.style.width = w + 'px'; ov.style.height = h + 'px'; }
                if (!_guiFitBad(ov, par)) { chosen = mode; break; }
            }
            const msg = 'GUI overlay fit: scale ' + guiScale + ', screen ' + Math.round(pr.width) + 'x' + Math.round(pr.height) + ', overlay was ' +
                Math.round(before.width) + 'x' + Math.round(before.height) + ' -> sizing "' + chosen + '"';
            if (msg !== _guiFitLogged) { _guiFitLogged = msg; try { logLuaOutput('info', msg); } catch (e) { /* diagnostics only */ } }
        }
        window.addEventListener('resize', () => {
            const ov = document.getElementById('gui-overlay');
            if (guiAuto) {   // the screen/window changed — recompute the auto scale and, if it changed, redraw the GUI
                const ns = _autoGuiScale();
                if (Math.abs(ns - guiScale) > 0.001) { setGuiScale('auto', true); return; }
            }
            if (ov && ov.classList.contains('active')) _applyGuiZoom(ov);
        });
        function setGuiScale(sc, fromResize) {
            guiAuto = true;                 // auto only
            guiScale = _autoGuiScale();
            _markGuiScaleButtons();
            const ov = document.getElementById('gui-overlay');
            _applyGuiZoom(ov);
            if (isPlaying) { try { renderGuiOverlayFromClient(); } catch (e) { console.warn('GUI scale re-render:', e); } }
            _notifyViewportChanged();
        }
        // The camera's ViewportSize (in GUI units = screen / guiScale) changed: scripts must be told, otherwise, for example,
        // the hotbar (camera:GetPropertyChangedSignal("ViewportSize") -> Grid.CellSize) keeps the old cell size
        // and after a UI scale change goes off the screen edge. Twice — immediately and after the DOM repaint (AbsoluteSize is taken from it).
        function _notifyViewportChanged() {
            if (!luaServerL && !luaClientL) return;
            const fire = () => {
                try {
                    for (const ref in luaByRef) {
                        if (luaByRef[ref].cls === 'Camera') fireLuaSignal(parseInt(ref), '__prop_ViewportSize', []);
                    }
                } catch (e) { console.warn('ViewportSize notify:', e); }
            };
            fire(); setTimeout(fire, 120);
        }
        window.addEventListener('resize', () => { if (isPlaying) _notifyViewportChanged(); });
        function _markGuiScaleButtons() {
            document.querySelectorAll('#quality-selector button[id^="g-"]').forEach(b => {
                b.classList.toggle('active', b.dataset.s === 'auto' ? guiAuto : (!guiAuto && Math.abs(parseFloat(b.dataset.s) - guiScale) < 0.01));
                if (b.dataset.s === 'auto') b.textContent = guiAuto ? 'UI auto ' + guiScale + '×' : 'UI auto';
            });
        }
        document.addEventListener('DOMContentLoaded', () => _markGuiScaleButtons());
        // TextScaled for DOM text: Roblox picks the largest font (up to 100) at which the text fits the element in width
        // and height. Previously the font was always equal to TextSize (16px), and the hotbar slot labels overlapped each other.
        let _fitCtx = null;
        function _fitScaledText(el, props) {
            if (!props || !props.TextScaled) {
                if (el._scaledRO) { el._scaledRO.disconnect(); el._scaledRO = null; }
                return;
            }
            const run = () => {
                const w = el.clientWidth, h = el.clientHeight;
                // UITextSizeConstraint (child): limits the final font size of TextScaled text to [Min, Max]
                let tMin = 4, tMax = 100;
                for (const k of (guiChildrenByRef[el.dataset.ref] || [])) {
                    const cp = guiPropsByRef[k];
                    if (cp && cp.cls === 'UITextSizeConstraint') {
                        if (typeof cp.MinTextSize === 'number') tMin = Math.max(1, cp.MinTextSize);
                        if (typeof cp.MaxTextSize === 'number') tMax = Math.max(tMin, cp.MaxTextSize);
                        break;
                    }
                }
                // The element has no size yet (hidden, height 0 at the start of the appear tween) — the font is minimal. Previously there was
                // just a return here, and the text lived with the literal TextSize (for TextScaled labels it's 100px): when the custom
                // ProximityPrompt appeared (Druns_PP: Group.Size.Y = 0 -> tween) huge text popped up for ~0.4 s.
                if (!(w > 0 && h > 0)) { el.style.fontSize = tMin + 'px'; return; }
                const lines = String(el.textContent || '').split('\n');
                if (!_fitCtx) _fitCtx = document.createElement('canvas').getContext('2d');
                let size = Math.max(tMin, Math.min(tMax, (h / lines.length) * 0.95));
                _fitCtx.font = size + 'px sans-serif';
                const widest = Math.max(...lines.map(l => _fitCtx.measureText(l).width), 1);
                if (widest > w) size = Math.max(tMin, size * (w / widest) * 0.98);
                el.style.fontSize = size + 'px';
                el.style.whiteSpace = 'nowrap';
                el.style.lineHeight = 'normal';
                // The canvas measures with a different font than the DOM (and differently in different WebViews) — we finish by the real overflow
                for (let i = 0; i < 12 && size > tMin && el.scrollWidth > w + 1; i++) {
                    size = Math.max(tMin, size * 0.9); el.style.fontSize = size + 'px';
                }
            };
            run();
            if (!el._scaledRO && typeof ResizeObserver !== 'undefined') {
                el._scaledRO = new ResizeObserver(run);
                el._scaledRO.observe(el);
            }
        }
        function domInputXY(e) {
            // For touch events we take the finger that caused the event (changedTouches), not touches[0]: with the joystick held
            // touches[0] is it, and a tap on an inventory slot got the stick's coordinates (mouse.X/Y → «slot not pressed»).
            let t = null;
            if (e.changedTouches && e.changedTouches.length) {
                t = Array.from(e.changedTouches).find(x => !isJoyTouch(x)) || e.changedTouches[0];
            } else if (e.touches && e.touches.length) {
                t = e.touches[0];
            }
            return t ? _clientToGui(t.clientX, t.clientY) : _clientToGui(e.clientX, e.clientY);
        }

        function guiCreateDomNode(ref, props) {
            const el = document.createElement(props.cls === 'TextButton' || props.cls === 'ImageButton' ? 'button' : 'div');
            el.className = 'rbx-gui-el';
            el.dataset.ref = ref;
            el.dataset.cls = props.cls;
            applyGuiElementStyle(el, props);
            if (props.cls === 'TextButton' || props.cls === 'ImageButton') {
                el.style.outline = 'none';
                // A button click is a real Lua signal (fireLuaSignal),
                // GuiButton.Activated = a click or a tap (together with MouseButton1Click). It was never fired for GUI buttons (only for
                // Tool), so every script on .Activated — the whole TV desktop: Start, menu, «Exit TV», close — did nothing
                el.addEventListener('click', () => { fireLuaSignal(ref, 'MouseButton1Click', []); fireLuaSignal(ref, 'Activated', [null, 1]); });
                el.addEventListener('mousedown', () => fireLuaSignal(ref, 'MouseButton1Down', []));
                el.addEventListener('mouseup', () => fireLuaSignal(ref, 'MouseButton1Up', []));
                // touchend is NOT passive and with preventDefault — otherwise right after
                el.addEventListener('touchstart', (e) => {
                    const t0 = e.touches && e.touches[0];
                    el._tapStart = t0 ? { x: t0.clientX, y: t0.clientY } : null;
                    fireLuaSignal(ref, 'MouseButton1Down', []);
                }, { passive: true });
                el.addEventListener('touchend', (e) => {
                    e.preventDefault();
                    fireLuaSignal(ref, 'MouseButton1Up', []);
                    // A finger that travelled > 12 px scrolled something (a row of tabs, a list) — that is not a tap on the button
                    const t1 = e.changedTouches && e.changedTouches[0], s0 = el._tapStart;
                    if (t1 && s0 && Math.hypot(t1.clientX - s0.x, t1.clientY - s0.y) > 12) return;
                    fireLuaSignal(ref, 'MouseButton1Click', []); fireLuaSignal(ref, 'Activated', [null, 1]);
                }, { passive: false });
            }
            // MouseEnter/MouseLeave — on ANY GuiObject in real Roblox,
            // not only buttons (Frame/TextLabel support them too).
            el.addEventListener('mouseenter', () => fireLuaSignal(ref, 'MouseEnter', []));
            el.addEventListener('mouseleave', () => fireLuaSignal(ref, 'MouseLeave', []));
            // InputBegan/InputEnded — also on ANY GuiObject (unlike
            el.addEventListener('mousedown', (e) => fireLuaSignal(ref, 'InputBegan', [domInputTypeName(e, false), ...domInputXY(e)]));
            el.addEventListener('mouseup', (e) => fireLuaSignal(ref, 'InputEnded', [domInputTypeName(e, false), ...domInputXY(e)]));
            // Touch equivalents — see
            el.addEventListener('touchstart', (e) => fireLuaSignal(ref, 'InputBegan', [domInputTypeName(e, false), ...domInputXY(e)]), { passive: true });
            el.addEventListener('touchend', (e) => fireLuaSignal(ref, 'InputEnded', [domInputTypeName(e, false), ...domInputXY(e)]), { passive: true });
            // FocusLost/Focused — TextBox (a contentEditable div, see
            if (props.cls === 'TextBox') {
                let enterPressed = false;
                // On some mobile browsers a bare tap on a contentEditable
                // div (without tabindex) focuses the element but does NOT bring up the
                // on-screen keyboard — an explicit .focus() is needed inside the touch
                // handler itself. Without it the field looks broken: the cursor
                // seems to appear, but you can't type.
                el.tabIndex = 0;
                el.addEventListener('touchend', (e) => {
                    e.preventDefault();
                    el.focus();
                }, { passive: false });
                el.addEventListener('mousedown', () => el.focus());
                // Live editing of contentEditable doesn't make it into guiPropsByRef
                el.addEventListener('input', () => { if (guiPropsByRef[ref]) guiPropsByRef[ref].Text = el.textContent; });
                el.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') { enterPressed = true; el.blur(); }
                });
                el.addEventListener('focus', () => { _focusedTextBoxRef = ref; fireLuaSignal(ref, 'Focused', []); });
                el.addEventListener('blur', () => {
                    if (_focusedTextBoxRef === ref) _focusedTextBoxRef = -1;
                    fireLuaSignal(ref, 'FocusLost', [enterPressed]);
                    enterPressed = false;
                });
            }
            return el;
        }

