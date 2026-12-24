---
title: 不应出现在导出里
---

# 导出标题

正文包含==高亮==、<u>下划线</u>、<span onclick="x">源码HTML</span>、脚注[^a]和行内公式 $a^2$。

![点](assets/dot.png)

<script>alert('xss')</script>

```mermaid
graph TD
  A --> B
```

```plantuml
@startuml
Alice -> 张三 : 你好
张三 --> Alice : 收到
@enduml
```

$$
E = mc^2
$$

| 名称 | 数量 |
| --- | ---: |
| 苹果 | 3 |

[^a]: 脚注内容
